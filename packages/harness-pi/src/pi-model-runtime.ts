import type { HarnessV2ResolvedAuthentication } from '@ai-sdk/harness';
import { isAccessTokenExpiringSoon } from '@ai-sdk/harness/utils';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import {
  createModels,
  type Api,
  type Model,
  type MutableModels,
  type Provider,
} from '@earendil-works/pi-ai';
import type { ProviderConfig } from '@earendil-works/pi-coding-agent';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import { groqProvider } from '@earendil-works/pi-ai/providers/groq';
import { mistralProvider } from '@earendil-works/pi-ai/providers/mistral';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter';
import { vercelAIGatewayProvider } from '@earendil-works/pi-ai/providers/vercel-ai-gateway';
import { xaiProvider } from '@earendil-works/pi-ai/providers/xai';
import { resolveDirectProviderBaseUrl } from './pi-auth';
import { VERSION } from './version';

/**
 * Value sent in the `User-Agent` and `x-client-app` headers of model requests.
 */
export const PI_CLIENT_APP = `ai-sdk-harness-pi/${VERSION}`;

/**
 * Default model IDs per Pi provider when turn settings do not request one.
 * Mirrors `@earendil-works/pi-coding-agent`'s `defaultModelPerProvider` for
 * direct/login providers and uses `anthropic/claude-sonnet-5.5` for AI Gateway.
 */
const DEFAULT_PI_PROVIDER_MODEL_IDS: Readonly<Record<string, string>> = {
  'vercel-ai-gateway': 'anthropic/claude-sonnet-5.5',
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-6.2-sol',
  'openai-codex': 'gpt-6.2-sol',
  google: 'gemini-4-argon',
  xai: 'grok-4.7',
  'github-copilot': 'gpt-6.1-sol',
  groq: 'openai/gpt-oss-120b',
  mistral: 'mistral-medium-latest',
  openrouter: 'moonshotai/kimi-k2.7-code',
};

/**
 * Prompt cache retention setting forwarded to Pi's model streaming options.
 */
export type PiCacheRetention = 'none' | 'short' | 'long';

/**
 * Pi model access for one drive: model lookup plus the stream function that
 * sends a model request with the drive's credentials.
 */
export type PiModelRuntime = {
  /**
   * Resolves a model ID (or the active provider's default when omitted) to
   * Pi's model definition. Throws when Pi's catalog does not know the model.
   */
  resolveModel(options?: {
    /**
     * Model ID, e.g. `anthropic/claude-sonnet-5.5`. When omitted, uses the
     * active provider's default model.
     */
    modelId?: string;
  }): Model<Api>;

  /**
   * Stream function used by Pi's agent loop for every model request.
   */
  streamFn: StreamFn;
};

const PROVIDER_FACTORIES: Readonly<Record<string, () => Provider>> = {
  'vercel-ai-gateway': vercelAIGatewayProvider,
  anthropic: anthropicProvider,
  openai: openaiProvider,
  google: googleProvider,
  xai: xaiProvider,
  groq: groqProvider,
  mistral: mistralProvider,
  openrouter: openrouterProvider,
  'openai-codex': openaiCodexProvider,
  'github-copilot': githubCopilotProvider,
};

const cachedProviderModels = new Map<string, MutableModels>();

/**
 * Returns a cached `MutableModels` collection with the requested provider
 * registered. Each collection holds only the provider's static model catalog,
 * so sharing it across drives and harness instances is safe.
 */
function getProviderModels(options: {
  readonly providerId: string;
}): MutableModels {
  const { providerId } = options;
  const cached = cachedProviderModels.get(providerId);
  if (cached != null) return cached;

  const factory = PROVIDER_FACTORIES[providerId];
  if (factory == null) {
    throw new Error(`Pi harness: unsupported provider '${providerId}'.`);
  }
  const models = createModels();
  models.setProvider(factory());
  cachedProviderModels.set(providerId, models);
  return models;
}

/**
 * Looks up a model in a provider's catalog, trying the raw ID first and then
 * stripping an optional `<provider>/` prefix.
 */
function lookupProviderModel(options: {
  readonly models: MutableModels;
  readonly providerId: string;
  readonly modelId: string;
}): Model<Api> | undefined {
  const { models, providerId, modelId } = options;
  const direct = models.getModel(providerId, modelId);
  if (direct != null) return direct;

  const prefix = `${providerId}/`;
  if (modelId.startsWith(prefix)) {
    const stripped = modelId.slice(prefix.length);
    const strippedMatch = models.getModel(providerId, stripped);
    if (strippedMatch != null) return strippedMatch;

    const hyphenated = stripped.replace(/(\d)\.(\d)/g, '$1-$2');
    if (hyphenated !== stripped) {
      return models.getModel(providerId, hyphenated);
    }
  }

  return undefined;
}

/**
 * Returns a built-in Pi provider that implements streaming for the given `api`.
 */
function getStreamProviderForApi(
  api: Api,
): Pick<Provider, 'stream' | 'streamSimple'> {
  switch (api) {
    case 'anthropic-messages':
      return anthropicProvider();
    case 'google-generative-ai':
      return googleProvider();
    case 'mistral-conversations':
      return mistralProvider();
    case 'openai-completions':
      return openAICompletionsApi();
    default:
      return openaiProvider();
  }
}

/**
 * Registers caller-provided `ProviderConfig` definitions on a fresh
 * `MutableModels` collection so custom models and API overrides are available
 * to `resolveModel()` and `streamSimple()`.
 */
function applyCustomProviders(options: {
  /**
   * Models collection to register custom providers on.
   */
  readonly models: MutableModels;

  /**
   * Custom provider configurations keyed by provider ID.
   */
  readonly providers: Readonly<Record<string, ProviderConfig>>;
}): void {
  const { models, providers } = options;
  for (const [providerId, config] of Object.entries(providers)) {
    const existing = models.getProvider(providerId);
    const baseModels = existing?.getModels() ?? [];
    const customModels: Model<Api>[] = [];
    for (const entry of config.models ?? []) {
      if (entry.type != null && entry.type !== 'chat') continue;
      const api = entry.api ?? config.api;
      if (api == null) continue;
      customModels.push({
        id: entry.id,
        name: entry.name,
        api,
        provider: providerId,
        baseUrl: entry.baseUrl ?? config.baseUrl ?? existing?.baseUrl ?? '',
        reasoning: entry.reasoning,
        input: entry.input,
        cost: entry.cost,
        contextWindow: entry.contextWindow,
        maxTokens: entry.maxTokens,
        headers:
          config.headers != null || entry.headers != null
            ? { ...config.headers, ...entry.headers }
            : undefined,
        compat: entry.compat,
      });
    }
    const inheritedModels: Model<Api>[] = baseModels
      .filter(base => !customModels.some(custom => custom.id === base.id))
      .map(base => {
        const updated: Model<Api> = { ...base };
        if (config.baseUrl != null) {
          updated.baseUrl = config.baseUrl;
        }
        if (config.headers != null) {
          updated.headers = { ...base.headers, ...config.headers };
        }
        return updated;
      });
    const mergedModels: Model<Api>[] = [...inheritedModels, ...customModels];
    const provider: Provider = {
      id: providerId,
      name: config.name ?? existing?.name ?? providerId,
      baseUrl: config.baseUrl ?? existing?.baseUrl,
      headers:
        config.headers != null ? { ...config.headers } : existing?.headers,
      auth:
        config.apiKey != null
          ? {
              apiKey: {
                name: `${config.name ?? providerId} API key`,
                resolve: async () => ({ auth: { apiKey: config.apiKey! } }),
              },
            }
          : (existing?.auth ?? {
              apiKey: {
                name: `${config.name ?? providerId} API key`,
                resolve: async () => undefined,
              },
            }),
      getModels: () => mergedModels,
      stream: (model, context, streamOptions) =>
        (existing ?? getStreamProviderForApi(model.api)).stream(
          model,
          context,
          streamOptions,
        ),
      streamSimple: (model, context, streamOptions) =>
        config.streamSimple != null
          ? config.streamSimple(model, context, streamOptions)
          : (existing ?? getStreamProviderForApi(model.api)).streamSimple(
              model,
              context,
              streamOptions,
            ),
    };
    models.setProvider(provider);
  }
}

/**
 * Resolves the `apiKey` to pass to `models.streamSimple()` without leaking the
 * active provider's credential to a separate custom provider.
 */
function resolveStreamApiKey(options: {
  readonly modelProvider: string;
  readonly activeProviderId: string;
  readonly activeApiKey?: string;
  readonly customProviders?: Readonly<Record<string, ProviderConfig>>;
}): string | undefined {
  const { modelProvider, activeProviderId, activeApiKey, customProviders } =
    options;
  const customConfig = customProviders?.[modelProvider];
  if (customConfig?.apiKey !== undefined) {
    return customConfig.apiKey;
  }
  if (modelProvider === activeProviderId) {
    return activeApiKey;
  }
  return undefined;
}

/**
 * Resolves a model ID across the active provider and any custom-registered
 * providers.
 */
function lookupModelWithCustomProviders(options: {
  /**
   * Models collection to search.
   */
  readonly models: MutableModels;

  /**
   * Active provider ID.
   */
  readonly providerId: string;

  /**
   * Requested model ID (may be `<provider>/<model>` or bare `<model>`).
   */
  readonly modelId: string;

  /**
   * Custom provider IDs registered on `models`.
   */
  readonly customProviderIds: readonly string[];
}): Model<Api> | undefined {
  const { models, providerId, modelId, customProviderIds } = options;
  const primary = lookupProviderModel({ models, providerId, modelId });
  if (primary != null) return primary;

  for (const customId of customProviderIds) {
    const match = lookupProviderModel({
      models,
      providerId: customId,
      modelId,
    });
    if (match != null) return match;
  }
  return undefined;
}

/**
 * Creates the model runtime for one drive from the host-resolved
 * authentication.
 */
export function createPiModelRuntime(options: {
  readonly auth: HarnessV2ResolvedAuthentication;
  readonly headers?: Readonly<Record<string, string>>;
  readonly providers?: Readonly<Record<string, ProviderConfig>>;
  readonly cacheRetention?: PiCacheRetention;
}): PiModelRuntime {
  const {
    auth,
    headers: customHeaders,
    providers: customProviders,
    cacheRetention,
  } = options;
  const customProviderIds =
    customProviders != null ? Object.keys(customProviders) : [];

  const getModelsFor = (providerId: string): MutableModels => {
    if (customProviders == null || customProviderIds.length === 0) {
      return getProviderModels({ providerId });
    }
    const models = createModels();
    const factory = PROVIDER_FACTORIES[providerId];
    if (factory != null) {
      models.setProvider(factory());
    }
    applyCustomProviders({ models, providers: customProviders });
    return models;
  };

  if (auth.mode === 'ai-gateway') {
    const models = getModelsFor('vercel-ai-gateway');
    return {
      resolveModel(resolveOptions) {
        const requested = resolveOptions?.modelId?.trim();
        const modelId =
          requested != null && requested.length > 0
            ? requested
            : DEFAULT_PI_PROVIDER_MODEL_IDS['vercel-ai-gateway'];
        const model = lookupModelWithCustomProviders({
          models,
          providerId: 'vercel-ai-gateway',
          modelId,
          customProviderIds,
        });
        if (model == null) {
          throw new Error(
            `Pi harness: the model '${modelId}' is not available through AI Gateway.`,
          );
        }
        return model.provider === 'vercel-ai-gateway'
          ? { ...model, baseUrl: auth.baseUrl }
          : model;
      },
      streamFn: (model, context, streamOptions) =>
        models.streamSimple(model, context, {
          ...streamOptions,
          cacheRetention: streamOptions?.cacheRetention ?? cacheRetention,
          apiKey: resolveStreamApiKey({
            modelProvider: model.provider,
            activeProviderId: 'vercel-ai-gateway',
            activeApiKey: auth.apiKey ?? auth.oidcToken,
            customProviders,
          }),
          headers: {
            ...streamOptions?.headers,
            ...customHeaders,
            'User-Agent': PI_CLIENT_APP,
            'x-client-app': PI_CLIENT_APP,
          },
        }),
    };
  }

  const providerId = auth.provider;
  const models = getModelsFor(providerId);
  const customBaseUrl =
    auth.mode === 'direct'
      ? resolveDirectProviderBaseUrl({ provider: providerId, env: auth.env })
      : undefined;

  if (auth.mode === 'direct') {
    return {
      resolveModel(resolveOptions) {
        const requested = resolveOptions?.modelId?.trim();
        const modelId =
          requested != null && requested.length > 0
            ? requested
            : (DEFAULT_PI_PROVIDER_MODEL_IDS[providerId] ?? '');
        const model = lookupModelWithCustomProviders({
          models,
          providerId,
          modelId,
          customProviderIds,
        });
        if (model == null) {
          throw new Error(
            `Pi harness: the model '${modelId}' is not available for provider '${providerId}'.`,
          );
        }
        return customBaseUrl != null && model.provider === providerId
          ? { ...model, baseUrl: customBaseUrl }
          : model;
      },
      streamFn: (model, context, streamOptions) =>
        models.streamSimple(model, context, {
          ...streamOptions,
          cacheRetention: streamOptions?.cacheRetention ?? cacheRetention,
          apiKey: resolveStreamApiKey({
            modelProvider: model.provider,
            activeProviderId: providerId,
            activeApiKey: auth.apiKey,
            customProviders,
          }),
          headers: {
            ...streamOptions?.headers,
            ...customHeaders,
            'User-Agent': PI_CLIENT_APP,
            'x-client-app': PI_CLIENT_APP,
          },
        }),
    };
  }

  let currentToken = auth.token;
  return {
    resolveModel(resolveOptions) {
      const requested = resolveOptions?.modelId?.trim();
      const modelId =
        requested != null && requested.length > 0
          ? requested
          : (DEFAULT_PI_PROVIDER_MODEL_IDS[providerId] ?? '');
      const model = lookupModelWithCustomProviders({
        models,
        providerId,
        modelId,
        customProviderIds,
      });
      if (model == null) {
        throw new Error(
          `Pi harness: the model '${modelId}' is not available for provider '${providerId}'.`,
        );
      }
      return model;
    },
    streamFn: async (model, context, streamOptions) => {
      const usesActiveLoginToken =
        model.provider === providerId &&
        customProviders?.[model.provider]?.apiKey === undefined;
      if (
        usesActiveLoginToken &&
        auth.refresh != null &&
        currentToken.expiresAt != null &&
        isAccessTokenExpiringSoon({ expiresAt: currentToken.expiresAt })
      ) {
        currentToken = await auth.refresh();
      }
      return models.streamSimple(model, context, {
        ...streamOptions,
        cacheRetention: streamOptions?.cacheRetention ?? cacheRetention,
        apiKey: resolveStreamApiKey({
          modelProvider: model.provider,
          activeProviderId: providerId,
          activeApiKey: currentToken.accessToken,
          customProviders,
        }),
        headers: {
          ...streamOptions?.headers,
          ...customHeaders,
          'User-Agent': PI_CLIENT_APP,
          'x-client-app': PI_CLIENT_APP,
        },
      });
    },
  };
}
