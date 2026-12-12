import { createHash } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { cookies } from 'next/headers';
import { requireEnv } from './env';
import {
  OAuthError,
  refreshTokens,
  type OAuthTokens,
  type OAuthUser,
} from './vercel-oauth';

const SESSION_COOKIE = 'ai_sdk_playground_session';

// A refresh token is valid for 30 days, so the session cannot outlive it.
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const REFRESH_BEFORE_EXPIRY_MS = 60 * 1000;

export interface Team {
  id: string;
  name: string;

  /** URL slug of the team, such as in `vercel.com/<slug>`. */
  slug?: string;
}

export interface Session {
  user: OAuthUser;

  /**
   * Vercel access token (`vca_…`), valid for one hour. It is also the
   * credential for AI Gateway requests.
   */
  accessToken: string;

  /** Vercel refresh token (`vcr_…`), valid for 30 days and single use. */
  refreshToken?: string;

  /** When the access token expires, in milliseconds since the epoch. */
  expiresAt: number;

  /** The team whose AI Gateway the user granted access to. */
  team?: Team;
}

function getEncryptionKey(): Uint8Array {
  return createHash('sha256').update(requireEnv().sessionSecret).digest();
}

/** Reads the session from its encrypted cookie. */
export async function readSession(): Promise<Session | undefined> {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;

  if (!cookie) {
    return undefined;
  }

  try {
    const { payload } = await jwtDecrypt(cookie, getEncryptionKey());
    return payload.session as Session;
  } catch {
    // The cookie expired, was changed, or was encrypted with another secret.
    return undefined;
  }
}

/**
 * Stores the session in an encrypted, HTTP-only cookie, so the tokens never
 * reach browser JavaScript. Cookies can only be written in Route Handlers.
 */
export async function writeSession(session: Session): Promise<void> {
  const cookie = await new EncryptJWT({ session })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .encrypt(getEncryptionKey());

  (await cookies()).set(SESSION_COOKIE, cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

// The playground sends one request per model at the same time. A refresh
// token is single use, so those requests must share one refresh. The result
// stays available for a minute for requests that still carry the old cookie.
const refreshes = new Map<string, Promise<OAuthTokens>>();

function refreshOnce(refreshToken: string): Promise<OAuthTokens> {
  let refresh = refreshes.get(refreshToken);

  if (!refresh) {
    refresh = refreshTokens(refreshToken);
    refreshes.set(refreshToken, refresh);

    const forget = () => refreshes.delete(refreshToken);
    refresh.then(() => setTimeout(forget, 60 * 1000).unref()).catch(forget);
  }

  return refresh;
}

/**
 * Returns the session with an access token that is valid for at least another
 * minute, and refreshes the token when needed. Returns `undefined` when the
 * user has to sign in again.
 *
 * Call this from Route Handlers only: refreshing rewrites the session cookie,
 * which Server Components cannot do.
 */
export async function getFreshSession(): Promise<Session | undefined> {
  const session = await readSession();

  if (!session) {
    return undefined;
  }

  if (session.expiresAt - Date.now() > REFRESH_BEFORE_EXPIRY_MS) {
    return session;
  }

  if (!session.refreshToken) {
    if (session.expiresAt > Date.now()) {
      return session;
    }

    await clearSession();
    return undefined;
  }

  try {
    const tokens = await refreshOnce(session.refreshToken);
    const refreshed: Session = {
      ...session,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? session.refreshToken,
      expiresAt: Date.now() + tokens.expires_in * 1000,
    };

    await writeSession(refreshed);
    return refreshed;
  } catch (error) {
    // The refresh token expired, was revoked, or was used before. Only a new
    // sign-in can recover from that.
    if (error instanceof OAuthError && error.code === 'invalid_grant') {
      await clearSession();
      return undefined;
    }

    // Keep the session on other failures, such as a network error. AI Gateway
    // rejects the request if the access token really has expired.
    console.error('Could not refresh the Vercel access token:', error);
    return session;
  }
}
