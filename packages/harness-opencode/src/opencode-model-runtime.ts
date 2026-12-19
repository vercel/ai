import type { HarnessV2ResolvedAuthentication } from '@ai-sdk/harness';
import { VERSION } from './version';

/**
 * Value sent in the `User-Agent` and `x-client-app` headers of AI Gateway
 * requests.
 */
export const OPENCODE_CLIENT_APP = `ai-sdk-harness-opencode/${VERSION}`;

/**
 * Default `<provider>/<model>` IDs used when turn settings do not specify a
 * model ID.
 */
const DEFAULT_PROVIDER_MODEL_IDS: Readonly<Record<string, string>> = {
  vercel: 'vercel/anthropic/claude-sonnet-5.5',
  anthropic: 'anthropic/claude-sonnet-5-5',
  openai: 'openai/gpt-6.2-sol',
  google: 'google/gemini-4-argon',
  xai: 'xai/grok-4.7',
  'github-copilot': 'github-copilot/claude-sonnet-5-5',
  poe: 'poe/claude-sonnet-5.5',
  'opencode-go': 'opencode-go/claude-sonnet-5-5',
  gitlab: 'gitlab/duo-chat-sonnet-5',
};

/**
 * Network access of one drive: resolved provider ID, credential, optional base
 * URL for OpenCode's provider configuration, and a `fetch` function.
 */
export type OpenCodeModelRuntime = {
  /**
   * Resolved `HarnessV2` authentication mode and payload.
   */
  readonly authentication: HarnessV2ResolvedAuthentication;

  /**
   * OpenCode provider ID (`'vercel'` for AI Gateway, or the native provider ID).
   */
  readonly providerId: string;

  /**
   * API key or OAuth access token configured on OpenCode's provider.
   */
  readonly apiKey: string;

  /**
   * Optional base URL configured on OpenCode's provider.
   */
  readonly baseUrl?: string;

  /**
   * Performs a live HTTP request with the adapter's client headers attached
   * when routing through AI Gateway.
   */
  // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
};

/**
 * Formats a model ID as an OpenCode `<provider>/<model>` reference according
 * to the active authentication mode:
 * - `'ai-gateway'` (default): prefixes models with `vercel/`.
 * - `'direct'` / `'login'`: normalizes for `<provider>/<model>` without forcing
 *   `vercel/`.
 */
export function toOpenCodeModelId(options: {
  /**
   * Requested model ID, or `undefined` to use the active provider's default.
   */
  modelId?: string;

  /**
   * Resolved authentication mode and optional provider ID. Defaults to
   * `'ai-gateway'` behavior when omitted.
   */
  authentication?:
    | { readonly mode: 'ai-gateway' }
    | { readonly mode: 'direct' | 'login'; readonly provider: string };
}): string {
  const raw = options.modelId?.trim();
  const mode = options.authentication?.mode ?? 'ai-gateway';

  if (mode === 'ai-gateway') {
    if (raw == null || raw.length === 0) {
      return DEFAULT_PROVIDER_MODEL_IDS.vercel;
    }
    if (raw.startsWith('vercel/')) {
      return raw;
    }
    return `vercel/${raw}`;
  }

  const provider =
    options.authentication != null && 'provider' in options.authentication
      ? options.authentication.provider
      : undefined;

  if (raw == null || raw.length === 0) {
    if (
      provider != null &&
      Object.hasOwn(DEFAULT_PROVIDER_MODEL_IDS, provider)
    ) {
      return DEFAULT_PROVIDER_MODEL_IDS[provider];
    }
    return DEFAULT_PROVIDER_MODEL_IDS.anthropic;
  }

  const normalized = raw.startsWith('vercel/')
    ? raw.slice('vercel/'.length)
    : raw;

  if (normalized.includes('/')) {
    return normalized;
  }

  return provider != null ? `${provider}/${normalized}` : normalized;
}

/**
 * Normalizes an AI Gateway base URL to include OpenCode's expected `/v1` suffix.
 */
function normalizeGatewayBaseUrl(options: {
  /**
   * Raw base URL from resolved AI Gateway authentication.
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
 * Resolves the optional custom base URL environment variable for a direct
 * provider.
 */
function resolveDirectBaseUrl(options: {
  readonly provider: string;
  readonly env: Readonly<Record<string, string>>;
}): string | undefined {
  switch (options.provider) {
    case 'anthropic':
      return options.env.ANTHROPIC_BASE_URL;
    case 'openai':
      return options.env.OPENAI_BASE_URL;
    case 'xai':
      return options.env.XAI_BASE_URL;
    case 'gitlab':
      return options.env.GITLAB_INSTANCE_URL;
  }
}

/**
 * Creates the model runtime for one drive from centralized
 * `HarnessV2DriveContext.authentication()`.
 */
export function createOpenCodeModelRuntime(options: {
  /**
   * Resolved authentication from `await context.authentication()`.
   */
  readonly authentication: HarnessV2ResolvedAuthentication;

  /**
   * Optional additional HTTP headers to attach to model requests.
   */
  readonly headers?: Readonly<Record<string, string>>;

  /**
   * Optional explicit OpenCode provider ID override.
   */
  readonly provider?: string;
}): OpenCodeModelRuntime {
  const { authentication, headers: customHeaders, provider } = options;

  const applyCustomHeaders = (headers: Headers): void => {
    if (customHeaders == null) return;
    for (const [name, value] of Object.entries(customHeaders)) {
      headers.set(name, value);
    }
  };

  if (authentication.mode === 'ai-gateway') {
    const normalizedBaseUrl = normalizeGatewayBaseUrl({
      baseUrl: authentication.baseUrl,
    });
    return {
      authentication,
      providerId: provider ?? 'vercel',
      apiKey: authentication.apiKey ?? authentication.oidcToken,
      baseUrl: normalizedBaseUrl,
      // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
      fetch(input, init) {
        const request = new Request(input, init);
        const headers = new Headers(request.headers);
        applyCustomHeaders(headers);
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

  if (authentication.mode === 'direct') {
    const resolvedProviderId = provider ?? authentication.provider;
    const baseUrl = resolveDirectBaseUrl({
      provider: resolvedProviderId,
      env: authentication.env,
    });
    const runtime: {
      authentication: HarnessV2ResolvedAuthentication;
      providerId: string;
      apiKey: string;
      baseUrl?: string;
      fetch: OpenCodeModelRuntime['fetch'];
    } = {
      authentication,
      providerId: resolvedProviderId,
      apiKey: authentication.apiKey,
      // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
      fetch(input, init) {
        if (customHeaders == null) {
          return globalThis.fetch(input, init);
        }
        const request = new Request(input, init);
        const headers = new Headers(request.headers);
        applyCustomHeaders(headers);
        return globalThis.fetch(request, {
          ...init,
          method: request.method,
          headers,
        });
      },
    };
    if (baseUrl != null) {
      runtime.baseUrl = baseUrl;
    }
    return runtime;
  }

  const enterpriseUrl = authentication.token.metadata?.enterpriseUrl;
  const runtime: {
    authentication: HarnessV2ResolvedAuthentication;
    providerId: string;
    apiKey: string;
    baseUrl?: string;
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
    fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
  } = {
    authentication,
    providerId: provider ?? authentication.provider,
    apiKey: authentication.token.accessToken,
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
    fetch(input, init) {
      if (customHeaders == null) {
        return globalThis.fetch(input, init);
      }
      const request = new Request(input, init);
      const headers = new Headers(request.headers);
      applyCustomHeaders(headers);
      return globalThis.fetch(request, {
        ...init,
        method: request.method,
        headers,
      });
    },
  };
  if (enterpriseUrl != null) {
    runtime.baseUrl = enterpriseUrl;
  }
  return runtime;
}
