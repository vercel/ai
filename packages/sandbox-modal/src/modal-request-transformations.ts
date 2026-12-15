import {
  HarnessCapabilityUnsupportedError,
  type HarnessV1RequestTransformation,
} from '@ai-sdk/harness';
import { ExperimentalOutboundPolicy, type Sandbox } from 'modal';
import {
  GRPC_STATUS_FAILED_PRECONDITION,
  MODAL_PROVIDER_ID,
  getErrorCode,
  hasSandboxFinishedMessage,
  restrictsOutboundNetwork,
  type ModalSandboxCreateParams,
} from './utils';

/**
 * Tag on sandboxes that were created with Modal's outbound policy. Modal only
 * replaces the policy of such a sandbox and does not report which sandboxes
 * have one, so the tag is how a reattached session knows.
 */
const REQUEST_TRANSFORMATIONS_TAG = 'ai-sdk-request-transformations';

/**
 * Matchers that are accepted although Modal cannot express them, because the
 * rule is applied to its whole host.
 */
const HOST_WIDE_MATCHERS: ReadonlySet<string> = new Set([
  'host',
  'path',
  'headers',
]);

const SHARED_VALUE_NOTE =
  'The most recently supplied value for a host and header is used by every harness session on the sandbox session, so credentials that must be kept apart need separate sandbox sessions.';

type ModalHeaderReplacement = {
  domain: string;
  headers: Record<string, string>;
};

/**
 * Rejects creation options that a sandbox with request transformations cannot
 * be created with. Modal does not apply outbound restrictions to the HTTPS
 * traffic of a sandbox that has an outbound policy, so restrictions fail here
 * instead of being silently left unenforced.
 */
export function assertRequestTransformationSettings({
  functionName,
  createParams,
}: {
  functionName: string;
  createParams: ModalSandboxCreateParams;
}): void {
  if (restrictsOutboundNetwork(createParams)) {
    throw new Error(
      `${functionName}: requestTransformations cannot be combined with blockNetwork, outboundCidrAllowlist, or outboundDomainAllowlist. Modal does not restrict the outbound HTTPS traffic of a sandbox that uses its outbound policy.`,
    );
  }
}

/**
 * Creation parameters for a sandbox that accepts request transformations. The
 * sandbox starts with an empty outbound policy, which is enough for Modal to
 * replace the policy later, and without the allow-all allowlists, which Modal
 * does not combine with an outbound policy.
 */
export function withRequestTransformationSettings(
  createParams: ModalSandboxCreateParams,
): ModalSandboxCreateParams {
  const {
    outboundCidrAllowlist: _outboundCidrAllowlist,
    outboundDomainAllowlist: _outboundDomainAllowlist,
    ...openNetworkParams
  } = createParams;
  return {
    ...openNetworkParams,
    tags: { ...createParams.tags, [REQUEST_TRANSFORMATIONS_TAG]: 'true' },
    experimentalOutboundPolicy: toModalOutboundPolicy([]),
  };
}

/**
 * Whether a running sandbox accepts request transformations: it carries the
 * tag of a sandbox created with an outbound policy.
 */
export function supportsRequestTransformations(
  tags: Record<string, string>,
): boolean {
  return tags[REQUEST_TRANSFORMATIONS_TAG] === 'true';
}

/**
 * Owns the outbound policy of one live sandbox. Modal replaces the whole
 * policy on every update and does not report the current one, so every
 * mutation composes the complete policy from private state: what Modal can
 * express, one value per host and header, shared by every harness session on
 * the sandbox session. A session that reattaches to a running sandbox starts
 * without that state: its first mutation replaces whatever an earlier session
 * installed.
 */
export class ModalRequestTransformationManager {
  readonly #sandbox: Sandbox;
  #replacements: ReadonlyArray<ModalHeaderReplacement> = [];
  #mutationQueue: Promise<void> = Promise.resolve();

  constructor({ sandbox }: { sandbox: Sandbox }) {
    this.#sandbox = sandbox;
  }

  setRequestTransformations(
    transformations: ReadonlyArray<HarnessV1RequestTransformation>,
  ): Promise<void> {
    return this.#enqueueMutation(() =>
      this.#apply(toModalHeaderReplacements(transformations)),
    );
  }

  addRequestTransformations(
    transformations: ReadonlyArray<HarnessV1RequestTransformation>,
  ): Promise<void> {
    return this.#enqueueMutation(() =>
      this.#apply(
        mergeHeaderReplacements({
          managed: this.#replacements,
          incoming: toModalHeaderReplacements(transformations),
        }),
      ),
    );
  }

  #enqueueMutation(operation: () => Promise<void>): Promise<void> {
    /*
     * Each mutation derives a complete replacement from private state, so
     * mutations run in invocation order, and a failed one must not poison the
     * queue.
     */
    const result = this.#mutationQueue.then(operation);
    this.#mutationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async #apply(
    replacements: ReadonlyArray<ModalHeaderReplacement>,
  ): Promise<void> {
    const outboundPolicy = toModalOutboundPolicy(replacements);
    try {
      await this.#sandbox.experimentalUpdateOutboundPolicy(outboundPolicy);
    } catch (error) {
      if (
        getErrorCode(error) !== GRPC_STATUS_FAILED_PRECONDITION ||
        hasSandboxFinishedMessage(error)
      ) {
        throw error;
      }
      throw createRequestTransformationError(
        "Modal cannot change the request transformations of this sandbox. A sandbox accepts them only when it was created with Modal's outbound policy, which createModalNetworkSandboxSession() does when `requestTransformations: true` is passed.",
        error,
      );
    }
    this.#replacements = replacements;
  }
}

/**
 * Maps request transformations onto Modal's header replacements, which are
 * scoped by host alone. A rule's `path` and `headers` matchers are accepted
 * without narrowing the rule: it is applied to every request to its host, so
 * the real header values are attached to every request the sandbox sends
 * there, with or without the placeholder. Rules that this widening would
 * change in ways a caller cannot expect are rejected: rules with a `method`
 * or `queryString` matcher or any other matcher Modal cannot express, and
 * rules that set the same header to different values for the same host or for
 * overlapping hosts.
 */
export function toModalHeaderReplacements(
  transformations: ReadonlyArray<HarnessV1RequestTransformation>,
): ModalHeaderReplacement[] {
  const replacements: ModalHeaderReplacement[] = [];

  for (const { match, transform } of transformations) {
    assertHostWideMatchers(match);

    // Hosts are case-insensitive, so they are compared in lower case.
    const domain = match.host.toLowerCase();
    for (const [header, rawValue] of Object.entries(transform.headers)) {
      const value = escapeModalSecretReferences(rawValue);
      const conflict = findHeaderValueConflict(replacements, {
        domain,
        header,
        value,
      });
      if (conflict != null) {
        throw createRequestTransformationError(
          `Modal holds one value per host and header for the whole sandbox session and applies it to every request to its host, so one call cannot set the "${header}" header to different values for "${conflict.domain}" and "${domain}". ${SHARED_VALUE_NOTE}`,
        );
      }
      setHeaderValue(replacements, { domain, header, value });
    }
  }

  return replacements;
}

/**
 * Rejects a rule limited by a matcher that Modal cannot express. Modal applies
 * a rule to every request to its host, so `path` and `headers` matchers are
 * accepted without narrowing the rule, and every other matcher is rejected.
 */
function assertHostWideMatchers(
  match: HarnessV1RequestTransformation['match'],
): void {
  for (const [matcher, value] of Object.entries(match)) {
    if (value != null && !HOST_WIDE_MATCHERS.has(matcher)) {
      throw createRequestTransformationError(
        `Modal applies a request transformation to every request to its host, so the transformation for "${match.host}" cannot be limited with a ${matcher} matcher. Only path and headers matchers are accepted, and they do not narrow the transformation: its headers are attached to every request the sandbox sends to that host, with or without the placeholder. A method or queryString matcher, or any other matcher Modal cannot express, is rejected.`,
      );
    }
  }
}

/**
 * Modal resolves `$KEY` in a header value against a secret, and `$$` is a
 * literal `$`, so every `$` of a value is doubled.
 */
function escapeModalSecretReferences(value: string): string {
  return value.split('$').join('$$');
}

function toModalOutboundPolicy(
  replacements: ReadonlyArray<ModalHeaderReplacement>,
): ExperimentalOutboundPolicy {
  return replacements.reduce(
    (outboundPolicy, replacement) =>
      outboundPolicy.withHeaderReplacement(replacement),
    new ExperimentalOutboundPolicy(),
  );
}

/**
 * Whether two Modal domain patterns can match the same host. `*` matches
 * every host, and `*.example.com` matches `example.com` and its subdomains.
 */
function hostPatternsOverlap(first: string, second: string): boolean {
  return (
    hostPatternCovers({ pattern: first, host: second }) ||
    hostPatternCovers({ pattern: second, host: first })
  );
}

function hostPatternCovers({
  pattern,
  host,
}: {
  pattern: string;
  host: string;
}): boolean {
  if (pattern === host || pattern === '*') return true;
  if (!pattern.startsWith('*.')) return false;
  const apex = pattern.slice(2);
  const hostName = host.startsWith('*.') ? host.slice(2) : host;
  return hostName === apex || hostName.endsWith(`.${apex}`);
}

/**
 * Adds header replacements to the managed ones. The latest value wins: each
 * incoming header replaces the managed value for the same host pattern and
 * header name. A value for a host pattern that overlaps a different managed
 * pattern holding a different value for that header is rejected, because
 * which of the two Modal would apply is ambiguous.
 */
function mergeHeaderReplacements({
  managed,
  incoming,
}: {
  managed: ReadonlyArray<ModalHeaderReplacement>;
  incoming: ReadonlyArray<ModalHeaderReplacement>;
}): ModalHeaderReplacement[] {
  const merged = managed.map(({ domain, headers }) => ({
    domain,
    headers: { ...headers },
  }));
  for (const { domain, headers } of incoming) {
    for (const [header, value] of Object.entries(headers)) {
      setHeaderValue(merged, { domain, header, value });
    }
  }
  // After the merge every incoming value is held for its own host pattern, so
  // a conflict can only come from a different, overlapping pattern.
  for (const { domain, headers } of incoming) {
    for (const [header, value] of Object.entries(headers)) {
      const conflict = findHeaderValueConflict(merged, {
        domain,
        header,
        value,
      });
      if (conflict != null) {
        throw createRequestTransformationError(
          `Modal holds one value per host and header for the whole sandbox session and applies it to every request to its host, so the "${header}" header for "${domain}" cannot be set to a value that differs from the one held for the overlapping host "${conflict.domain}": which of the two Modal would apply is ambiguous. ${SHARED_VALUE_NOTE}`,
        );
      }
    }
  }
  return merged;
}

/**
 * Finds a replacement whose host pattern overlaps `domain` and that holds a
 * different value for `header`. Modal holds one value per host and header,
 * so such a pair leaves open which value a request receives.
 */
function findHeaderValueConflict(
  replacements: ReadonlyArray<ModalHeaderReplacement>,
  { domain, header, value }: { domain: string; header: string; value: string },
): ModalHeaderReplacement | undefined {
  return replacements.find(replacement => {
    const heldHeader = findHeaderName(replacement.headers, header);
    return (
      heldHeader != null &&
      replacement.headers[heldHeader] !== value &&
      hostPatternsOverlap(replacement.domain, domain)
    );
  });
}

/**
 * Sets a header in the replacement for `domain`, adding the replacement when
 * there is none. Header names are case-insensitive, so a header keeps the
 * spelling it was first set with.
 */
function setHeaderValue(
  replacements: ModalHeaderReplacement[],
  { domain, header, value }: { domain: string; header: string; value: string },
): void {
  let replacement = replacements.find(candidate => candidate.domain === domain);
  if (replacement == null) {
    replacement = { domain, headers: {} };
    replacements.push(replacement);
  }
  replacement.headers[findHeaderName(replacement.headers, header) ?? header] =
    value;
}

function findHeaderName(
  headers: Record<string, string>,
  name: string,
): string | undefined {
  const header = name.toLowerCase();
  return Object.keys(headers).find(
    candidate => candidate.toLowerCase() === header,
  );
}

function createRequestTransformationError(
  message: string,
  cause?: unknown,
): HarnessCapabilityUnsupportedError {
  return new HarnessCapabilityUnsupportedError({
    harnessId: MODAL_PROVIDER_ID,
    message,
    ...(cause === undefined ? {} : { cause }),
  });
}
