import type { HarnessV2ResolvedAuthentication } from '@ai-sdk/harness';
import { isAccessTokenExpiringSoon } from '@ai-sdk/harness/utils';
import type { FxProviderCredentials } from 'libfx';
import { VERSION } from './version';

/**
 * Value sent in the `User-Agent` and `x-client-app` headers of AI Gateway
 * requests.
 */
export const FX_CLIENT_APP = `ai-sdk-harness-fx-v2/${VERSION}`;

/**
 * Default model IDs per fx runtime provider when turn settings do not request
 * one.
 *
 * `gateway` matches libfx 0.0.16's built-in default model and is passed
 * explicitly so a replayed turn uses the same model however libfx resolves an
 * unset one. `codex` and `grok` have no built-in default in libfx, so we
 * provide native defaults for model-less turns.
 */
export const DEFAULT_FX_PROVIDER_MODEL_IDS: Readonly<
  Record<FxModelRuntime['provider'], string>
> = {
  gateway: 'spacexai/grok-4.7',
  codex: 'gpt-6.2-sol',
  grok: 'grok-4.7',
};

/**
 * Origin libfx sends AI Gateway requests to.
 */
export const FX_GATEWAY_ORIGIN = 'https://ai-gateway.vercel.sh';

/**
 * AI Gateway network access for one drive.
 */
export type FxGatewayModelRuntime = {
  /**
   * Provider mode used by libfx.
   */
  provider: 'gateway';

  /**
   * AI Gateway credential.
   */
  apiKey: string;

  /**
   * Performs a request libfx made, e.g. a model request.
   */
  /* oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature. */
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
};

/**
 * Subscription provider network access for one drive (`codex` or `grok`).
 */
export type FxSubscriptionModelRuntime = {
  /**
   * Subscription provider mode used by libfx.
   */
  provider: 'codex' | 'grok';

  /**
   * Resolves credentials for the subscription provider, refreshing through the
   * host engine when the access token is expiring soon.
   */
  credentials: () => Promise<FxProviderCredentials>;

  /**
   * Performs a request libfx made, e.g. a model request.
   */
  /* oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature. */
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
};

/**
 * Network access of one drive: either AI Gateway credentials or a subscription
 * provider (`codex` or `grok`), plus the `fetch` that performs requests.
 */
export type FxModelRuntime = FxGatewayModelRuntime | FxSubscriptionModelRuntime;

/**
 * Builds an AI Gateway runtime that rewrites requests targeting
 * `FX_GATEWAY_ORIGIN` to the configured base URL and attaches fx client headers
 * (plus `x-vercel-team-id` when present).
 */
function createGatewayModelRuntime(options: {
  apiKey: string;
  baseUrl: string;
  teamId?: string;
  headers?: Readonly<Record<string, string>>;
  fetchImplementation?: typeof globalThis.fetch;
}): FxGatewayModelRuntime {
  const {
    apiKey,
    baseUrl,
    teamId,
    headers: customHeaders,
    fetchImplementation,
  } = options;
  const base = new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);

  return {
    provider: 'gateway',
    apiKey,
    /* oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature. */
    fetch(input, init) {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const isGatewayOrigin = url.origin === FX_GATEWAY_ORIGIN;
      const target = isGatewayOrigin
        ? new URL(url.pathname.slice(1) + url.search, base)
        : url;
      const headers = new Headers(request.headers);
      if (customHeaders != null) {
        for (const [name, value] of Object.entries(customHeaders)) {
          headers.set(name, value);
        }
      }
      headers.set('User-Agent', FX_CLIENT_APP);
      headers.set('x-client-app', FX_CLIENT_APP);
      if (teamId != null && teamId.length > 0 && isGatewayOrigin) {
        headers.set('x-vercel-team-id', teamId);
      }
      const doFetch = fetchImplementation ?? globalThis.fetch;
      return doFetch(target, {
        ...init,
        method: request.method,
        headers,
      });
    },
  };
}

/**
 * Creates the network access of one drive from the host-resolved
 * `HarnessV2ResolvedAuthentication`.
 */
export function createFxModelRuntime(options: {
  authentication: HarnessV2ResolvedAuthentication;
  headers?: Readonly<Record<string, string>>;
  fetch?: typeof globalThis.fetch;
}): FxModelRuntime {
  const {
    authentication,
    headers: customHeaders,
    fetch: fetchImplementation,
  } = options;

  if (
    authentication.mode === 'ai-gateway' ||
    authentication.mode === 'direct'
  ) {
    const apiKey =
      authentication.mode === 'ai-gateway'
        ? (authentication.apiKey ?? authentication.oidcToken)
        : authentication.apiKey;
    const baseUrl =
      authentication.mode === 'ai-gateway'
        ? authentication.baseUrl
        : (authentication.env.AI_GATEWAY_BASE_URL ?? FX_GATEWAY_ORIGIN);
    return createGatewayModelRuntime({
      apiKey,
      baseUrl,
      headers: customHeaders,
      fetchImplementation,
    });
  }

  if (authentication.provider === 'vercel') {
    return createGatewayModelRuntime({
      apiKey: authentication.token.accessToken,
      baseUrl: FX_GATEWAY_ORIGIN,
      teamId: authentication.token.metadata?.teamId,
      headers: customHeaders,
      fetchImplementation,
    });
  }

  if (
    authentication.provider === 'codex' ||
    authentication.provider === 'grok'
  ) {
    let currentToken = authentication.token;
    return {
      provider: authentication.provider,
      credentials: async () => {
        if (
          authentication.refresh != null &&
          currentToken.expiresAt != null &&
          isAccessTokenExpiringSoon({ expiresAt: currentToken.expiresAt })
        ) {
          currentToken = await authentication.refresh();
        }
        const credentials: FxProviderCredentials = {
          accessToken: currentToken.accessToken,
        };
        if (currentToken.refreshToken != null) {
          credentials.refreshToken = currentToken.refreshToken;
        }
        if (currentToken.metadata?.accountId != null) {
          credentials.accountId = currentToken.metadata.accountId;
        }
        if (currentToken.expiresAt != null) {
          credentials.expiresAt = currentToken.expiresAt;
        }
        return credentials;
      },
      /* oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature. */
      fetch(input, init) {
        const doFetch = fetchImplementation ?? globalThis.fetch;
        if (customHeaders == null) {
          return doFetch(input, init);
        }
        const request = new Request(input, init);
        const headers = new Headers(request.headers);
        for (const [name, value] of Object.entries(customHeaders)) {
          headers.set(name, value);
        }
        return doFetch(request, {
          ...init,
          method: request.method,
          headers,
        });
      },
    };
  }

  throw new Error(
    `fx harness: unsupported login provider '${authentication.provider}'.`,
  );
}
