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
export const PI_CLIENT_APP = `ai-sdk-harness-pi-v2/${VERSION}`;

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
 * Creates the model runtime for one drive from the host-resolved
 * authentication.
 */
export function createPiModelRuntime(options: {
  readonly auth: HarnessV2ResolvedAuthentication;
  readonly headers?: Readonly<Record<string, string>>;
}): PiModelRuntime {
  const { auth, headers: customHeaders } = options;

  if (auth.mode === 'ai-gateway') {
    const models = getProviderModels({ providerId: 'vercel-ai-gateway' });
    return {
      resolveModel(resolveOptions) {
        const requested = resolveOptions?.modelId?.trim();
        const modelId =
          requested != null && requested.length > 0
            ? requested
            : DEFAULT_PI_PROVIDER_MODEL_IDS['vercel-ai-gateway']!;
        const model = models.getModel('vercel-ai-gateway', modelId);
        if (model == null) {
          throw new Error(
            `Pi harness: the model '${modelId}' is not available through AI Gateway.`,
          );
        }
        return { ...model, baseUrl: auth.baseUrl };
      },
      streamFn: (model, context, streamOptions) =>
        models.streamSimple(model, context, {
          ...streamOptions,
          apiKey: auth.apiKey ?? auth.oidcToken,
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
  const models = getProviderModels({ providerId });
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
        const model = lookupProviderModel({ models, providerId, modelId });
        if (model == null) {
          throw new Error(
            `Pi harness: the model '${modelId}' is not available for provider '${providerId}'.`,
          );
        }
        return customBaseUrl != null
          ? { ...model, baseUrl: customBaseUrl }
          : model;
      },
      streamFn: (model, context, streamOptions) =>
        models.streamSimple(model, context, {
          ...streamOptions,
          apiKey: auth.apiKey,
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
      const model = lookupProviderModel({ models, providerId, modelId });
      if (model == null) {
        throw new Error(
          `Pi harness: the model '${modelId}' is not available for provider '${providerId}'.`,
        );
      }
      return model;
    },
    streamFn: async (model, context, streamOptions) => {
      if (
        auth.refresh != null &&
        currentToken.expiresAt != null &&
        isAccessTokenExpiringSoon({ expiresAt: currentToken.expiresAt })
      ) {
        currentToken = await auth.refresh();
      }
      return models.streamSimple(model, context, {
        ...streamOptions,
        apiKey: currentToken.accessToken,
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
