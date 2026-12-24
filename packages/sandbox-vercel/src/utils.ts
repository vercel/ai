import { HarnessSandboxAuthenticationError } from '@ai-sdk/harness';
import { Sandbox, Snapshot } from '@vercel/sandbox';

/**
 * Flattens an intersection of object types into a single object type so the
 * resolved shape displays as its named properties rather than a chain of
 * `A & B & C`.
 */
export type Prettify<T> = { [K in keyof T]: T[K] } & {};

/**
 * Distributes `Omit` across each member of a union instead of collapsing the
 * union to its common keys. `Sandbox.create`'s parameter is a union (a
 * git/tarball/no-source create variant and a snapshot-source create variant),
 * so a plain `Omit` would discard keys absent from any one member (e.g.
 * `runtime`, which the snapshot variant lacks) and merge the `source` shapes.
 * Applying `Omit` per-member preserves every variant intact; the `Prettify`
 * wrapper collapses each member's intersections into a readable object shape.
 */
export type DistributiveOmit<T, K extends keyof any> = T extends unknown
  ? Prettify<Omit<T, K>>
  : never;

/**
 * Parameters forwarded to `@vercel/sandbox`'s `Sandbox.create` when creating
 * a sandbox from scratch. Aliased directly from the underlying SDK so the
 * full surface — every option Vercel supports, including its native
 * `NetworkPolicy` — is available without us re-declaring it.
 */
export type VercelSandboxCreateParams = DistributiveOmit<
  NonNullable<Parameters<typeof Sandbox.create>[0]>,
  'onResume'
>;

/**
 * Base shape of `Sandbox.create` params extracted from the union (excludes
 * the `source: { type: 'snapshot' }` variant) so all create-time fields
 * are typed as present.
 */
export type BaseCreateSandboxParams = Exclude<
  VercelSandboxCreateParams,
  { source: { type: 'snapshot'; snapshotId: string } }
>;

export const VERCEL_PROVIDER_ID = 'vercel-sandbox';

/**
 * 30 minutes. The `@vercel/sandbox` SDK defaults to 5 minutes which is
 * too short for multi-step workflows — the VM expires between steps.
 */
export const DEFAULT_SANDBOX_TIMEOUT_MS = 30 * 60 * 1_000;

const LEGACY_RUNTIME_TO_IMAGE: Record<string, string> = {
  node22: 'vercel/sandbox/node:22',
  node24: 'vercel/sandbox/node:24',
  node26: 'vercel/sandbox/node:26',
};

const SNAPSHOT_POLL_INTERVAL_MS = 500;
const SNAPSHOT_POLL_TIMEOUT_MS = 30_000;
const TEMPLATE_SNAPSHOT_WAIT_TIMEOUT_MS = 60_000;

type SandboxLookupParams = {
  fetch?: typeof fetch;
  projectId?: string;
  teamId?: string;
  token?: string;
};

export function getSandboxLookupParams(
  settings: SandboxLookupParams,
): SandboxLookupParams {
  const { fetch, projectId, teamId, token } = settings;
  return {
    ...(fetch ? { fetch } : {}),
    ...(projectId ? { projectId } : {}),
    ...(teamId ? { teamId } : {}),
    ...(token ? { token } : {}),
  };
}

const VERCEL_SANDBOX_AUTHENTICATION_MESSAGE =
  'Vercel Sandbox authentication failed. Set VERCEL_OIDC_TOKEN, or pass token, teamId, and projectId to createVercelNetworkSandboxSession(), then verify that they can access Vercel Sandbox.';

export async function withVercelSandboxAuthenticationError<T>({
  settings,
  operation,
}: {
  settings: SandboxLookupParams;
  operation: () => Promise<T>;
}): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (
      !isVercelSandboxAuthenticationFailure({
        error,
        hasConfiguredCredentials: hasConfiguredCredentials(settings),
      })
    ) {
      throw error;
    }
    throw new HarnessSandboxAuthenticationError({
      message: VERCEL_SANDBOX_AUTHENTICATION_MESSAGE,
      sandboxProviderId: VERCEL_PROVIDER_ID,
      cause: error,
    });
  }
}

function hasConfiguredCredentials(settings: SandboxLookupParams): boolean {
  if (process.env.VERCEL_OIDC_TOKEN) return true;
  const { token, teamId, projectId } = getSandboxLookupParams(settings);
  return Boolean(token && teamId && projectId);
}

function isVercelSandboxAuthenticationFailure({
  error,
  hasConfiguredCredentials,
}: {
  error: unknown;
  hasConfiguredCredentials: boolean;
}): boolean {
  const seen = new Set<unknown>();
  let current = error;
  while (current != null && !seen.has(current)) {
    seen.add(current);
    if (typeof current === 'object') {
      const candidate = current as {
        name?: unknown;
        message?: unknown;
        code?: unknown;
        cause?: unknown;
        response?: { status?: unknown; statusCode?: unknown };
      };
      if (
        candidate.response?.status === 401 ||
        candidate.response?.status === 403 ||
        candidate.response?.statusCode === 401 ||
        candidate.response?.statusCode === 403
      ) {
        return true;
      }
      if (
        typeof candidate.name === 'string' &&
        VERCEL_AUTHENTICATION_ERROR_NAMES.has(candidate.name)
      ) {
        return true;
      }
      if (
        typeof candidate.message === 'string' &&
        VERCEL_AUTHENTICATION_ERROR_MESSAGE.test(candidate.message)
      ) {
        return true;
      }
      if (
        !hasConfiguredCredentials &&
        candidate.code === 'ERR_INVALID_ARG_TYPE' &&
        typeof candidate.message === 'string' &&
        candidate.message.includes('"path" argument') &&
        candidate.message.includes('Received undefined')
      ) {
        return true;
      }
      current = candidate.cause;
      continue;
    }
    break;
  }
  return false;
}

const VERCEL_AUTHENTICATION_ERROR_NAMES = new Set([
  'AccessTokenMissingError',
  'LocalOidcContextError',
  'OAuthError',
  'RefreshAccessTokenFailedError',
  'VercelOidcContextError',
  'VercelOidcTokenError',
]);

const VERCEL_AUTHENTICATION_ERROR_MESSAGE =
  /Could not get credentials from OIDC context|No authentication found|Failed to (?:retrieve|refresh) authentication token|Missing credentials parameters to access the Vercel API|Authentication failed/i;

export function supportsLegacySandboxRuntime(): boolean {
  return Sandbox.prototype != null && 'runtime' in Sandbox.prototype;
}

export function normalizeLegacySandboxRuntime<T extends object>(
  createParams: T,
): T {
  if (!('runtime' in createParams) || createParams.runtime == null) {
    return createParams;
  }

  if (supportsLegacySandboxRuntime()) {
    return createParams;
  }

  const { runtime, ...rest } = createParams as T & {
    runtime?: unknown;
    image?: unknown;
    source?: unknown;
  };

  if ('image' in rest && rest.image != null) {
    throw new TypeError('`runtime` and `image` cannot be used together.');
  }

  if (
    'source' in rest &&
    typeof rest.source === 'object' &&
    rest.source != null &&
    'type' in rest.source &&
    rest.source.type === 'snapshot'
  ) {
    throw new TypeError('`runtime` cannot be used with a snapshot source.');
  }

  const mappedImage =
    typeof runtime === 'string' ? LEGACY_RUNTIME_TO_IMAGE[runtime] : undefined;

  if (mappedImage == null) {
    throw new Error(
      `Unsupported Vercel Sandbox runtime "${String(runtime)}" for @vercel/sandbox v5+. Use the \`image\` option instead (for example, "vercel/sandbox/universal" or "vercel/sandbox/python:3.14").`,
    );
  }

  return {
    ...rest,
    image: mappedImage,
  } as T;
}

export function withDefaultSandboxSettings(
  createParams: BaseCreateSandboxParams,
): BaseCreateSandboxParams {
  const normalized = normalizeLegacySandboxRuntime(createParams);
  return {
    ...normalized,
    timeout: normalized.timeout ?? DEFAULT_SANDBOX_TIMEOUT_MS,
  };
}

export async function ensureTemplateSnapshot({
  baseParams,
  templateName,
  onCreate,
  lookupParams,
  abortSignal,
}: {
  baseParams: BaseCreateSandboxParams;
  templateName: string;
  onCreate: (sandbox: Sandbox) => Promise<void>;
  lookupParams: SandboxLookupParams;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const snapshotExpiration = baseParams.snapshotExpiration ?? 0;
  let createdSnapshotId: string | undefined;
  let onCreateStarted = false;

  try {
    await Sandbox.getOrCreate({
      ...baseParams,
      name: templateName,
      persistent: false,
      snapshotExpiration,
      onCreate: async sandbox => {
        onCreateStarted = true;
        await onCreate(sandbox);
        const snapshot = await sandbox.snapshot({
          expiration: snapshotExpiration,
          ...(abortSignal ? { signal: abortSignal } : {}),
        });
        createdSnapshotId = snapshot.snapshotId;
      },
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
  } catch (error) {
    if (onCreateStarted || !isSandboxNameConflictError(error)) {
      throw error;
    }
  }

  return (
    createdSnapshotId ??
    (await pollForTemplateSnapshotWithTimeout({
      name: templateName,
      lookupParams,
      abortSignal,
      timeoutMs: TEMPLATE_SNAPSHOT_WAIT_TIMEOUT_MS,
    }))
  );
}

export function createLiveSandboxFromSnapshot({
  baseParams,
  snapshotId,
  liveName,
}: {
  baseParams: BaseCreateSandboxParams;
  snapshotId: string;
  liveName?: string;
}): Promise<Sandbox> {
  const {
    runtime: _runtime,
    image: _image,
    architecture: _architecture,
    source: _source,
    ...forkParams
  } = baseParams as DistributiveOmit<
    BaseCreateSandboxParams,
    'runtime' | 'image' | 'architecture' | 'source'
  > & {
    runtime?: unknown;
    image?: unknown;
    architecture?: unknown;
    source?: unknown;
  };
  return Sandbox.create({
    ...forkParams,
    source: { type: 'snapshot', snapshotId },
    ...(liveName != null ? { name: liveName } : {}),
  });
}

export async function pollForTemplateSnapshot({
  name,
  lookupParams,
  abortSignal,
}: {
  name: string;
  lookupParams: SandboxLookupParams;
  abortSignal: AbortSignal | undefined;
}): Promise<string> {
  return pollForTemplateSnapshotWithTimeout({
    name,
    lookupParams,
    abortSignal,
    timeoutMs: SNAPSHOT_POLL_TIMEOUT_MS,
  });
}

async function pollForTemplateSnapshotWithTimeout({
  name,
  lookupParams,
  abortSignal,
  timeoutMs,
}: {
  name: string;
  lookupParams: SandboxLookupParams;
  abortSignal: AbortSignal | undefined;
  timeoutMs: number;
}): Promise<string> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    abortSignal?.throwIfAborted();

    const snapshots = await Snapshot.list({
      ...lookupParams,
      name,
      sortOrder: 'desc',
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
    for await (const snapshot of snapshots) {
      if (
        snapshot.status === 'created' &&
        snapshot.creationMethod === 'manual'
      ) {
        return snapshot.id;
      }
    }

    await new Promise<void>(resolve =>
      setTimeout(resolve, SNAPSHOT_POLL_INTERVAL_MS),
    );
  }
  throw new Error(
    `Timed out waiting for snapshot of template "${name}" to publish.`,
  );
}

function isSandboxNameConflictError(error: unknown): boolean {
  if (typeof error !== 'object' || error == null) {
    return false;
  }

  const candidate = error as {
    message?: unknown;
    response?: { status?: unknown };
    json?: { error?: { message?: unknown } };
  };
  const messages = [candidate.message, candidate.json?.error?.message];
  return (
    (candidate.response?.status === 400 ||
      candidate.response?.status === 409) &&
    messages.some(
      message =>
        typeof message === 'string' &&
        /sandbox.*name.*already exists/i.test(message),
    )
  );
}
