import { isRecord } from '@ai-sdk/provider-utils';
import type { HarnessV2LoginToken } from '../../v2/harness-v2-authentication';

/**
 * Parses an unknown object into a normalized `HarnessV2LoginToken` if it has a
 * non-empty `accessToken` string and valid optional `refreshToken`,
 * `expiresAt`, and `metadata` fields.
 */
export function parseLoginToken(options: {
  readonly value: unknown;
}): HarnessV2LoginToken | undefined {
  if (!isRecord(options.value)) return;
  const candidate = options.value;
  if (
    typeof candidate.accessToken !== 'string' ||
    candidate.accessToken.length === 0
  ) {
    return;
  }

  const token: {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: number;
    metadata?: Readonly<Record<string, string>>;
  } = {
    accessToken: candidate.accessToken,
  };

  if (
    typeof candidate.refreshToken === 'string' &&
    candidate.refreshToken.length > 0
  ) {
    token.refreshToken = candidate.refreshToken;
  }
  if (
    typeof candidate.expiresAt === 'number' &&
    Number.isFinite(candidate.expiresAt)
  ) {
    token.expiresAt = candidate.expiresAt;
  }
  if (isRecord(candidate.metadata)) {
    const metadata: Record<string, string> = Object.create(null);
    let hasMetadata = false;
    for (const [key, entry] of Object.entries(candidate.metadata)) {
      if (typeof entry === 'string') {
        metadata[key] = entry;
        hasMetadata = true;
      }
    }
    if (hasMetadata) {
      token.metadata = metadata;
    }
  }

  return token;
}
