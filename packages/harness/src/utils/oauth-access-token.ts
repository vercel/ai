import {
  isRecord,
  safeParseJSON,
  validateDownloadUrl,
} from '@ai-sdk/provider-utils';
import { getJwtExpiresAt } from './native-subscription/jwt';

const DEFAULT_REFRESH_WINDOW_MS = 300_000;

export function validateOAuthUrl({
  url,
  label = 'OAuth URL',
}: {
  readonly url: string;
  readonly label?: string;
}): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (error) {
    throw new Error(`${label} is not a valid URL.`, { cause: error });
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use https:, got ${parsed.protocol}`);
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error(`${label} must not contain embedded credentials.`);
  }

  if (parsed.hash !== '') {
    throw new Error(`${label} must not contain a fragment.`);
  }

  try {
    validateDownloadUrl(parsed.href);
  } catch (error) {
    throw new Error(`${label} is not allowed.`, { cause: error });
  }

  return parsed;
}

export type OAuthCredential = {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: number;
};

export type RefreshOAuthAccessTokenResult = {
  readonly accessToken: string;
  readonly expiresAt: number;
  readonly refreshToken?: string;
};

export function isAccessTokenExpiringSoon({
  expiresAt,
  now = Date.now(),
  refreshWindowMs = DEFAULT_REFRESH_WINDOW_MS,
}: {
  readonly expiresAt: number;
  readonly now?: number;
  readonly refreshWindowMs?: number;
}): boolean {
  return expiresAt <= now + refreshWindowMs;
}

export async function refreshOAuthAccessToken({
  tokenUrl,
  clientId,
  refreshToken,
  requestFormat = 'form',
  headers,
  fetch: fetchImplementation = globalThis.fetch,
}: {
  readonly tokenUrl: string;
  readonly clientId: string;
  readonly refreshToken: string;
  readonly requestFormat?: 'json' | 'form';
  readonly headers?: Record<string, string>;
  readonly fetch?: typeof globalThis.fetch;
}): Promise<RefreshOAuthAccessTokenResult> {
  const validatedTokenUrl = validateOAuthUrl({
    url: tokenUrl,
    label: 'OAuth token URL',
  });

  const values = {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
  };
  const response = await fetchImplementation(validatedTokenUrl.href, {
    method: 'POST',
    headers: {
      'content-type':
        requestFormat === 'json'
          ? 'application/json'
          : 'application/x-www-form-urlencoded',
      ...headers,
    },
    body:
      requestFormat === 'json'
        ? JSON.stringify(values)
        : new URLSearchParams(values).toString(),
    redirect: 'error',
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(
      `OAuth access token refresh failed with status ${response.status}.`,
    );
  }

  const parsed = await safeParseJSON({ text: responseText });
  if (!parsed.success || !isRecord(parsed.value)) {
    throw new Error('OAuth access token refresh returned invalid JSON.');
  }

  const accessToken = parsed.value.access_token;
  if (typeof accessToken !== 'string' || accessToken.length === 0) {
    throw new Error(
      'OAuth access token refresh response is missing access_token.',
    );
  }

  const expiresAt = await resolveExpiresAt({
    accessToken,
    expiresIn: parsed.value.expires_in,
  });
  const rotatedRefreshToken = parsed.value.refresh_token;
  if (
    rotatedRefreshToken != null &&
    (typeof rotatedRefreshToken !== 'string' ||
      rotatedRefreshToken.length === 0)
  ) {
    throw new Error(
      'OAuth access token refresh response contains an invalid refresh_token.',
    );
  }

  return {
    accessToken,
    expiresAt,
    ...(typeof rotatedRefreshToken === 'string'
      ? { refreshToken: rotatedRefreshToken }
      : {}),
  };
}

async function resolveExpiresAt({
  accessToken,
  expiresIn,
}: {
  accessToken: string;
  expiresIn: unknown;
}): Promise<number> {
  if (
    typeof expiresIn === 'number' &&
    Number.isFinite(expiresIn) &&
    expiresIn >= 0
  ) {
    return Date.now() + expiresIn * 1000;
  }

  const jwtExpiresAt = await getJwtExpiresAt({ token: accessToken });
  if (jwtExpiresAt != null) return jwtExpiresAt;

  throw new Error(
    'OAuth access token refresh response does not include a usable expiry.',
  );
}
