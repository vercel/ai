import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { requireEnv } from './env';

// Sign in with Vercel endpoints, as advertised at
// https://vercel.com/.well-known/openid-configuration
const ISSUER = 'https://vercel.com';
const AUTHORIZATION_ENDPOINT = 'https://vercel.com/oauth/authorize';
const TOKEN_ENDPOINT = 'https://api.vercel.com/login/oauth/token';
const REVOCATION_ENDPOINT = 'https://api.vercel.com/login/oauth/token/revoke';
const JWKS = createRemoteJWKSet(new URL('https://vercel.com/.well-known/jwks'));

// These scopes only cover identity and the refresh token. Access to AI Gateway
// is not a scope: it is the "AI Gateway: Use" permission that is configured on
// the Vercel App and that the user grants for a team on the consent page.
const SCOPE = 'openid email profile offline_access';

/** Cookie that keeps `state`, `nonce`, and `codeVerifier` during sign-in. */
export const OAUTH_COOKIE = 'ai_sdk_playground_oauth';

/**
 * Returns the path that the sign-in returns to. Only paths on this site are
 * allowed, so that the sign-in cannot redirect to another site.
 */
export function getReturnPath(value: string | null | undefined): string {
  return value?.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !hasControlCharacter(value)
    ? value
    : '/';
}

/**
 * Whether a string contains an ASCII control character. The URL parser removes
 * tabs and newlines before it parses, so a path such as `/\t/example.com`
 * would otherwise become the protocol-relative `//example.com`.
 */
function hasControlCharacter(value: string): boolean {
  return [...value].some(character => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

/**
 * Returns the URL that the callback redirects to after sign-in. Only the path
 * from the stored return path is used, and only if it stays on this origin, so
 * that a stored value cannot redirect the browser to another site.
 */
export function getReturnUrl(
  returnTo: string | null | undefined,
  origin: string,
): URL {
  const base = new URL(origin);
  const url = new URL(getReturnPath(returnTo), base);

  return url.origin === base.origin ? url : new URL('/', base);
}

export interface OAuthTokens {
  access_token: string;
  expires_in: number;
  id_token?: string;
  refresh_token?: string;
}

export interface OAuthUser {
  name: string;
  email?: string;
}

export class OAuthError extends Error {
  readonly code: string;

  constructor(code: string, description?: string) {
    super(description ? `${code}: ${description}` : code);
    this.name = 'OAuthError';
    this.code = code;
  }
}

/**
 * Starts the authorization code flow with PKCE. The caller keeps `state`,
 * `nonce`, and `codeVerifier` in a cookie and redirects the browser to `url`.
 */
export function createAuthorizationRequest({
  redirectUri,
  forceConsent,
}: {
  redirectUri: string;
  forceConsent: boolean;
}) {
  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');

  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: requireEnv().clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    state,
    nonce,
    code_challenge: createHash('sha256')
      .update(codeVerifier)
      .digest('base64url'),
    code_challenge_method: 'S256',
    // Shows the consent page again so that the user can choose another team.
    ...(forceConsent ? { prompt: 'consent' } : {}),
  }).toString();

  return { url, state, nonce, codeVerifier };
}

async function requestTokens(
  grant: Record<string, string>,
): Promise<OAuthTokens> {
  const { clientId, clientSecret } = requireEnv();

  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      ...grant,
    }),
  });
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new OAuthError(
      body.error ?? `http_${response.status}`,
      body.error_description,
    );
  }

  return body;
}

/** Exchanges the `code` from the callback for tokens. */
export function exchangeCode({
  code,
  codeVerifier,
  redirectUri,
}: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<OAuthTokens> {
  return requestTokens({
    grant_type: 'authorization_code',
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
  });
}

/**
 * Exchanges a refresh token for new tokens. Refresh tokens are single use:
 * the response contains the next one.
 */
export function refreshTokens(refreshToken: string): Promise<OAuthTokens> {
  return requestTokens({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
}

/** Revokes an access token together with its refresh token. */
export async function revokeToken(token: string): Promise<void> {
  const { clientId, clientSecret } = requireEnv();

  const response = await fetch(REVOCATION_ENDPOINT, {
    method: 'POST',
    body: new URLSearchParams({
      token,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  if (!response.ok) {
    throw new OAuthError(`http_${response.status}`);
  }
}

/**
 * Verifies the ID token signature and claims, and returns who signed in. The
 * ID token only proves identity: it cannot be used to call AI Gateway.
 */
export async function verifyIdToken(
  idToken: string | undefined,
  nonce: string,
): Promise<OAuthUser> {
  if (!idToken) {
    throw new OAuthError('missing_id_token');
  }

  const { payload } = await jwtVerify(idToken, JWKS, {
    issuer: ISSUER,
    audience: requireEnv().clientId,
    algorithms: ['RS256'],
    clockTolerance: '1 minute',
  });

  if (payload.nonce !== nonce) {
    throw new OAuthError('invalid_nonce');
  }

  const email = typeof payload.email === 'string' ? payload.email : undefined;
  const name = [payload.name, payload.preferred_username, email].find(
    value => typeof value === 'string' && value.length > 0,
  );

  return { name: typeof name === 'string' ? name : 'Vercel user', email };
}
