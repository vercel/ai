import type { OpenAICompatibleLanguageModelChatOptions } from '@ai-sdk/openai-compatible';
import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type LanguageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import type { ImageModelV4 } from '@ai-sdk/provider';
import { GmicloudChatLanguageModel } from './gmicloud-chat-language-model';
import type { GmicloudChatModelId } from './gmicloud-chat-options';
import { gmicloudErrorStructure } from './gmicloud-error';
import {
  GmicloudImageModel,
  gmicloudImageModelId,
} from './gmicloud-image-model';
import { VERSION } from './version';

export interface GmicloudProviderSettings {
  /**
   * GMI Cloud API key. Defaults to the `GMI_CLOUD_APIKEY` environment
   * variable (matching GMI's own SDK package).
   */
  apiKey?: Resolvable<string>;
  /**
   * Base URL for the API calls. Defaults to
   * `https://api.gmi-serving.com/v1`.
   */
  baseURL?: string;
  /**
   * Base URL for image generation. Defaults to
   * `https://console.gmicloud.ai/api/v1/ie/requestqueue/apikey`.
   */
  imageBaseURL?: string;
  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string>;
  /**
   * Custom fetch implementation. You can use it as a middleware to intercept
   * requests, or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;
}

type GmicloudTypedLanguageModel = WithProviderOptions<
  LanguageModelV4,
  {
    gmicloud?: ExtensibleProviderOptions<OpenAICompatibleLanguageModelChatOptions>;
  }
>;

export interface GmicloudProvider extends ProviderV4 {
  /**
   * Creates a GMI Cloud model for text generation.
   */
  (modelId: GmicloudChatModelId): GmicloudTypedLanguageModel;

  /**
   * Creates a GMI Cloud model for text generation.
   */
  languageModel(modelId: GmicloudChatModelId): GmicloudTypedLanguageModel;

  /**
   * Creates a GMI Cloud chat model for text generation.
   */
  chat(modelId: GmicloudChatModelId): GmicloudTypedLanguageModel;

  /**
   * Creates a GMI Cloud model for text-to-image generation.
   */
  imageModel(modelId: string): ImageModelV4;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export function createGmicloud(
  options: GmicloudProviderSettings = {},
): GmicloudProvider {
  const baseURL = withoutTrailingSlash(
    options.baseURL ?? 'https://api.gmi-serving.com/v1',
  );
  const imageBaseURL =
    withoutTrailingSlash(options.imageBaseURL) ??
    'https://console.gmicloud.ai/api/v1/ie/requestqueue/apikey';
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'GMI_CLOUD_APIKEY',
            description: 'GMI Cloud API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-gmicloud/${VERSION}`,
      ),
    );

  const createLanguageModel = (modelId: GmicloudChatModelId) => {
    return new GmicloudChatLanguageModel(modelId, {
      provider: `gmicloud.chat`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      errorStructure: gmicloudErrorStructure,
      includeUsage: true,
    });
  };

  const provider = (modelId: GmicloudChatModelId) =>
    createLanguageModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.chat = createLanguageModel;

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.imageModel = (modelId: string) => {
    if (modelId !== gmicloudImageModelId) {
      throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
    }
    return new GmicloudImageModel(modelId, {
      baseURL: imageBaseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  return provider;
}

export const gmicloud = createGmicloud();
