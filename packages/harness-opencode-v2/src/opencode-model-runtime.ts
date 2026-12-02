import { getAiGatewayAuthFromEnvV2 } from '@ai-sdk/harness/utils';
import { VERSION } from './version';

/**
 * Value sent in the `User-Agent` and `x-client-app` headers of AI Gateway
 * requests.
 */
export const OPENCODE_CLIENT_APP = `ai-sdk-harness-opencode-v2/${VERSION}`;

/**
 * Default model used when turn settings do not specify a model ID.
 */
export const DEFAULT_OPENCODE_MODEL_ID = 'anthropic/claude-sonnet-4.6';

/**
 * Network access of one drive: resolved AI Gateway credentials and base URL
 * for OpenCode's native `vercel` provider, plus a `fetch` that adds the
 * adapter's client headers.
 */
export type OpenCodeModelRuntime = {
  /**
   * AI Gateway credential.
   */
  apiKey: string;

  /**
   * Base URL for OpenCode's `vercel` provider (ending in `/v1`).
   */
  baseUrl: string;

  /**
   * Performs a live HTTP request with the adapter's client headers attached.
   */
  // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
};

/**
 * Formats an AI Gateway model slug (e.g. `'anthropic/claude-sonnet-4.6'`) as
 * an OpenCode `<provider>/<model>` reference (`'vercel/anthropic/claude-sonnet-4.6'`).
 */
export function toOpenCodeModelId(options: {
  /**
   * Requested model ID, or `undefined` to use `DEFAULT_OPENCODE_MODEL_ID`.
   */
  modelId?: string;
}): string {
  const raw = options.modelId?.trim();
  const slug = raw != null && raw.length > 0 ? raw : DEFAULT_OPENCODE_MODEL_ID;
  if (slug.startsWith('vercel/')) {
    return slug;
  }
  return `vercel/${slug}`;
}

/**
 * Normalizes an AI Gateway base URL to include OpenCode's expected `/v1` suffix.
 */
function normalizeGatewayBaseUrl(options: {
  /**
   * Raw base URL from `getAiGatewayAuthFromEnvV2`.
   */
  baseUrl: string;
}): string {
  const trimmed = options.baseUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) {
    return trimmed;
  }
  return `${trimmed}/v1`;
}

/**
 * Creates the AI Gateway model runtime for one drive.
 *
 * Resolves `AI_GATEWAY_API_KEY` (or `VERCEL_OIDC_TOKEN`) once per drive and
 * throws when no credential is available.
 */
export async function createOpenCodeModelRuntime(): Promise<OpenCodeModelRuntime> {
  /*
   * TODO: Only AI Gateway authentication is supported so far. Support other
   * providers once the harness offers a way to configure them.
   */
  const { apiKey, baseUrl } = await getAiGatewayAuthFromEnvV2();
  if (apiKey == null) {
    throw new Error(
      'OpenCode harness: no AI Gateway credential found. Set AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN.',
    );
  }
  const normalizedBaseUrl = normalizeGatewayBaseUrl({ baseUrl });

  return {
    apiKey,
    baseUrl: normalizedBaseUrl,
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
    fetch(input, init) {
      const request = new Request(input, init);
      const headers = new Headers(request.headers);
      headers.set('User-Agent', OPENCODE_CLIENT_APP);
      headers.set('x-client-app', OPENCODE_CLIENT_APP);
      return globalThis.fetch(request, {
        ...init,
        method: request.method,
        headers,
      });
    },
  };
}
