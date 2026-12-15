import { getFireworksLanguageModelEntry } from './fireworks-model-catalog';
import {
  OpenAICompatibleChatLanguageModel,
  OpenAICompatibleCompletionLanguageModel,
  OpenAICompatibleEmbeddingModel,
  type OpenAICompatibleLanguageModelCompletionOptions,
  type ProviderErrorStructure,
} from '@ai-sdk/openai-compatible';
import type {
  EmbeddingModelV4,
  ExtensibleProviderOptions,
  ImageModelV4,
  LanguageModelV4,
  ProviderV4,
  WithProviderOptions,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolveWith,
  loadApiKey,
  mapReasoningToProviderEffort,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { z, type ZodInfer } from './zod';
import type {
  FireworksChatModelId,
  FireworksLanguageModelOptions,
} from './fireworks-chat-options';
import type { FireworksCompletionModelId } from './fireworks-completion-options';
import type {
  FireworksEmbeddingModelId,
  FireworksEmbeddingModelOptions,
} from './fireworks-embedding-options';
import { FireworksImageModel } from './fireworks-image-model';
import type { FireworksImageModelOptions } from './fireworks-image-model-options';
import type { FireworksImageModelId } from './fireworks-image-options';
import { VERSION } from './version';

export type FireworksErrorData = ZodInfer<typeof fireworksErrorSchema>;

const fireworksErrorSchema = z.object({
  error: z.union([
    z.string(),
    z.object({
      message: z.string(),
      object: z.string().nullish(),
      type: z.string().nullish(),
      param: z.any().nullish(),
      code: z.union([z.string(), z.number()]).nullish(),
    }),
  ]),
});

const fireworksErrorStructure: ProviderErrorStructure<FireworksErrorData> = {
  errorSchema: fireworksErrorSchema,
  errorToMessage: data =>
    typeof data.error === 'string' ? data.error : data.error.message,
};

export interface FireworksProviderSettings {
  /**
   * Fireworks API key. Default value is taken from the `FIREWORKS_API_KEY`
   * environment variable.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;
  /**
   * Base URL for the API calls.
   */
  baseURL?: string;
  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string>;
  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;
}

type FireworksTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { fireworks?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface FireworksProvider extends ProviderV4 {
  /**
   * Creates a model for text generation.
   */
  (
    modelId: FireworksChatModelId,
  ): FireworksTypedModel<LanguageModelV4, FireworksLanguageModelOptions>;

  /**
   * Creates a chat model for text generation.
   */
  chatModel(
    modelId: FireworksChatModelId,
  ): FireworksTypedModel<LanguageModelV4, FireworksLanguageModelOptions>;

  /**
   * Creates a completion model for text generation.
   */
  completionModel(
    modelId: FireworksCompletionModelId,
  ): FireworksTypedModel<
    LanguageModelV4,
    OpenAICompatibleLanguageModelCompletionOptions
  >;

  /**
   * Creates a chat model for text generation.
   */
  languageModel(
    modelId: FireworksChatModelId,
  ): FireworksTypedModel<LanguageModelV4, FireworksLanguageModelOptions>;

  /**
   * Creates a text embedding model for text generation.
   */
  embeddingModel(
    modelId: FireworksEmbeddingModelId,
  ): FireworksTypedModel<EmbeddingModelV4, FireworksEmbeddingModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(
    modelId: FireworksEmbeddingModelId,
  ): FireworksTypedModel<EmbeddingModelV4, FireworksEmbeddingModelOptions>;

  /**
   * Creates a model for image generation.
   */
  image(
    modelId: FireworksImageModelId,
  ): FireworksTypedModel<ImageModelV4, FireworksImageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  imageModel(
    modelId: FireworksImageModelId,
  ): FireworksTypedModel<ImageModelV4, FireworksImageModelOptions>;
}

const defaultBaseURL = 'https://api.fireworks.ai/inference/v1';

export function createFireworks(
  options: FireworksProviderSettings = {},
): FireworksProvider {
  const baseURL = withoutTrailingSlash(options.baseURL ?? defaultBaseURL);
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'FIREWORKS_API_KEY',
            description: 'Fireworks API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-fireworks/${VERSION}`,
      ),
    );

  interface CommonModelConfig {
    provider: string;
    url: ({ path }: { path: string }) => string;
    headers: Resolvable<Record<string, string>>;
    fetch?: FetchFunction;
  }

  const getCommonModelConfig = (modelType: string): CommonModelConfig => ({
    provider: `fireworks.${modelType}`,
    url: ({ path }) => `${baseURL}${path}`,
    headers: getHeaders,
    fetch: options.fetch,
  });

  const createChatModel = (modelId: FireworksChatModelId) => {
    return new OpenAICompatibleChatLanguageModel(modelId, {
      ...getCommonModelConfig('chat'),
      includeUsage: true,
      errorStructure: fireworksErrorStructure,
      supportsMultiPartToolContent: true,
      supportsStructuredOutputs:
        getFireworksLanguageModelEntry(modelId).capabilities.language
          .structuredOutput.jsonSchema,
      mapReasoning: ({ reasoning, warnings }) =>
        mapReasoningToProviderEffort({
          reasoning,
          effortMap:
            getFireworksLanguageModelEntry(modelId).requestConfig.language
              .reasoningEffortMap,
          warnings,
        }),
      transformRequestBody: args => {
        const thinking = args.thinking as
          | { type?: string; budgetTokens?: number }
          | undefined;
        const reasoningHistory = args.reasoningHistory as string | undefined;
        const promptCacheKey = args.promptCacheKey as string | undefined;
        const serviceTier = args.serviceTier as string | undefined;

        const {
          thinking: _,
          reasoningHistory: __,
          promptCacheKey: ___,
          serviceTier: ____,
          ...rest
        } = args;

        return {
          ...rest,
          ...(promptCacheKey !== undefined && {
            prompt_cache_key: promptCacheKey,
          }),
          ...(serviceTier !== undefined && {
            service_tier: serviceTier,
          }),
          ...(thinking && {
            thinking: {
              type: thinking.type,
              ...(thinking.budgetTokens !== undefined && {
                budget_tokens: thinking.budgetTokens,
              }),
            },
          }),
          ...(reasoningHistory && {
            reasoning_history: reasoningHistory,
          }),
        };
      },
    });
  };

  const createCompletionModel = (modelId: FireworksCompletionModelId) =>
    new OpenAICompatibleCompletionLanguageModel(modelId, {
      ...getCommonModelConfig('completion'),
      includeUsage: true,
      errorStructure: fireworksErrorStructure,
    });

  const createEmbeddingModel = (modelId: FireworksEmbeddingModelId) =>
    new OpenAICompatibleEmbeddingModel(modelId, {
      ...getCommonModelConfig('embedding'),
      errorStructure: fireworksErrorStructure,
    });

  const createImageModel = (modelId: FireworksImageModelId) =>
    new FireworksImageModel(modelId, {
      ...getCommonModelConfig('image'),
      baseURL: baseURL ?? defaultBaseURL,
    });

  const provider = (modelId: FireworksChatModelId) => createChatModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.completionModel = createCompletionModel;
  provider.chatModel = createChatModel;
  provider.languageModel = createChatModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.image = createImageModel;
  provider.imageModel = createImageModel;
  return provider;
}

export const fireworks = createFireworks();
