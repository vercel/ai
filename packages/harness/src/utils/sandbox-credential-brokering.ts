import { randomBytes } from 'node:crypto';
import type { HarnessV1RequestTransformation } from '../v1';

const SANDBOX_CREDENTIAL_PLACEHOLDER_PREFIX = 'aisdkhc_';

export function generateSandboxCredentialPlaceholder(): string {
  return `${SANDBOX_CREDENTIAL_PLACEHOLDER_PREFIX}${randomBytes(32).toString('base64url')}`;
}

export function isSandboxCredentialPlaceholder(value: string): boolean {
  return /^aisdkhc_[A-Za-z0-9_-]{43}$/.test(value);
}

/**
 * Warns when credential brokering is unavailable, but only if real credentials
 * remain among the credentials forwarded into the sandbox.
 */
export function warnCredentialBrokeringUnavailable(options: {
  environment: Readonly<Record<string, string>>;
  forwardedEnvironment: Readonly<Record<string, string>>;
  credentialEnvironmentVariables: ReadonlyArray<string>;
}): void {
  const credentialEnvironmentVariables = [
    ...new Set(options.credentialEnvironmentVariables),
  ];
  const credentials = credentialEnvironmentVariables
    .map(name => options.environment[name])
    .filter(
      (credential): credential is string =>
        credential != null && credential.length > 0,
    );
  const forwardedCredentials = credentialEnvironmentVariables
    .map(name => options.forwardedEnvironment[name])
    .filter((credential): credential is string => credential != null);

  if (
    !credentials.some(credential =>
      forwardedCredentials.some(forwardedCredential =>
        forwardedCredential.includes(credential),
      ),
    )
  ) {
    return;
  }

  console.warn(
    'The sandbox implementation does not support configuring request transformations, so credential brokering does not work. Falling back to less secure credential forwarding.',
  );
}

export function maskSandboxCredentials({
  environment,
  credentialEnvironmentVariables,
}: {
  environment: Readonly<Record<string, string>>;
  credentialEnvironmentVariables: ReadonlyArray<string>;
}): Record<string, string> {
  const maskedEnvironment = { ...environment };
  for (const name of credentialEnvironmentVariables) {
    if (maskedEnvironment[name] != null) {
      maskedEnvironment[name] = name;
    }
  }
  return maskedEnvironment;
}

/**
 * Route restriction applied on top of a credential request transformation's
 * base `matchUrl`.
 */
export type CredentialRequestTransformationRoute = {
  /**
   * Allowed HTTP methods (for example, `['POST']`).
   */
  readonly method?: ReadonlyArray<string>;

  /**
   * Exact route path relative to `matchUrl`'s base pathname (for example,
   * `'/v1/messages'`), or an explicit path matcher object.
   */
  readonly path:
    | string
    | NonNullable<HarnessV1RequestTransformation['match']['path']>;
};

/**
 * Applies a route restriction onto a base credential transformation without
 * recomputing host, headers, or transformed header values.
 */
function applyRouteToTransformation(options: {
  base: HarnessV1RequestTransformation;
  basePath: string;
  route: CredentialRequestTransformationRoute;
}): HarnessV1RequestTransformation {
  const { base, basePath, route } = options;
  const pathMatcher =
    typeof route.path === 'string'
      ? { exact: `${basePath}/${route.path.replace(/^\/+/, '')}` }
      : route.path;
  return {
    match: {
      ...base.match,
      ...(route.method != null ? { method: [...route.method] } : {}),
      path: pathMatcher,
    },
    transform: base.transform,
  };
}

/**
 * Creates a credential request transformation for `matchUrl`, optionally scoped
 * to a single HTTP `route`.
 */
export function createCredentialRequestTransformation({
  matchUrl,
  matchHeaders,
  transformHeaders,
  route,
}: {
  matchUrl: string;
  matchHeaders: Readonly<Record<string, string>>;
  transformHeaders: Readonly<Record<string, string>>;
  route?: CredentialRequestTransformationRoute;
}): HarnessV1RequestTransformation {
  const url = new URL(matchUrl);
  const pathname = url.pathname.replace(/\/+$/, '');
  const base: HarnessV1RequestTransformation = {
    match: {
      host: url.hostname,
      ...(pathname.length === 0 ? {} : { path: { startsWith: pathname } }),
      headers: Object.entries(matchHeaders).map(([key, value]) => ({
        key: { exact: key },
        value: { exact: value },
      })),
    },
    transform: { headers: transformHeaders },
  };
  return route == null
    ? base
    : applyRouteToTransformation({ base, basePath: pathname, route });
}

/**
 * Creates one credential request transformation per entry in `routes` for
 * `matchUrl`, computing the base transformation once and scoping each entry to
 * its route.
 */
export function createCredentialRequestTransformations({
  matchUrl,
  matchHeaders,
  transformHeaders,
  routes,
}: {
  matchUrl: string;
  matchHeaders: Readonly<Record<string, string>>;
  transformHeaders: Readonly<Record<string, string>>;
  routes: ReadonlyArray<CredentialRequestTransformationRoute>;
}): HarnessV1RequestTransformation[] {
  const base = createCredentialRequestTransformation({
    matchUrl,
    matchHeaders,
    transformHeaders,
  });
  const basePath =
    base.match.path != null && 'startsWith' in base.match.path
      ? base.match.path.startsWith
      : '';
  return routes.map(route =>
    applyRouteToTransformation({ base, basePath, route }),
  );
}
