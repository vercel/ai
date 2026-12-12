export interface Env {
  clientId: string;
  clientSecret: string;
  sessionSecret: string;
}

/** Returns the app configuration, or `undefined` while it is incomplete. */
export function getEnv(): Env | undefined {
  const clientId = process.env.VERCEL_OAUTH_CLIENT_ID;
  const clientSecret = process.env.VERCEL_OAUTH_CLIENT_SECRET;
  const sessionSecret = process.env.SESSION_SECRET;

  if (!clientId || !clientSecret || !sessionSecret) {
    return undefined;
  }

  return { clientId, clientSecret, sessionSecret };
}

export function requireEnv(): Env {
  const env = getEnv();

  if (!env) {
    throw new Error(
      'VERCEL_OAUTH_CLIENT_ID, VERCEL_OAUTH_CLIENT_SECRET, and SESSION_SECRET must be set. See README.md.',
    );
  }

  return env;
}
