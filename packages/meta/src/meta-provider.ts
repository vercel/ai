import {
  NoSuchModelError,
  type ImageModelV4,
  type LanguageModelV4,
  type ProviderV4,
} from '@ai-sdk/provider';
import {
  generateId,
  loadApiKey,
  resolveWith,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { MetaImageModel } from './meta-image-model';
import type { MetaImageModelId } from './meta-image-model-options';
import { MetaResponsesLanguageModel } from './meta-responses-language-model';
import type { MetaResponsesModelId } from './meta-responses-language-model-options';
import { metaTools } from './meta-tools';
import { VERSION } from './version';

export interface MetaProvider extends ProviderV4 {
  /**
   * Creates a Meta model for text generation using the Responses API.
   */
  (modelId: MetaResponsesModelId): LanguageModelV4;

  /**
   * Creates a Meta model for text generation using the Responses API.
   */
  languageModel(modelId: MetaResponsesModelId): LanguageModelV4;

  /**
   * Creates a Meta model for text generation using the Responses API.
   */
  responses(modelId: MetaResponsesModelId): LanguageModelV4;

  /**
   * Creates a Meta model for image generation and editing.
   */
  image(modelId: MetaImageModelId): ImageModelV4;

  /**
   * Creates a Meta model for image generation and editing.
   */
  imageModel(modelId: MetaImageModelId): ImageModelV4;

  /**
   * Tools that Meta runs for the model on the Responses API.
   */
  tools: typeof metaTools;
}

export interface MetaProviderSettings {
  /**
   * Meta Model API key. Default value is taken from the `META_API_KEY`
   * environment variable.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;

  /**
   * Base URL for the API calls. Default: 'https://api.meta.ai/v1'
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

const defaultBaseURL = 'https://api.meta.ai/v1';

/**
 * Create a Meta provider instance.
 */
export function createMeta(options: MetaProviderSettings = {}): MetaProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? defaultBaseURL) ?? defaultBaseURL;
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'META_API_KEY',
            description: 'Meta Model API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-meta/${VERSION}`,
      ),
    );

  const createResponsesModel = (modelId: MetaResponsesModelId) =>
    new MetaResponsesLanguageModel(modelId, {
      provider: 'meta.responses',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      generateId,
    });

  const createImageModel = (modelId: MetaImageModelId) =>
    new MetaImageModel(modelId, {
      provider: 'meta.image',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = (modelId: MetaResponsesModelId) =>
    createResponsesModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createResponsesModel;
  provider.responses = createResponsesModel;
  provider.imageModel = createImageModel;
  provider.image = createImageModel;
  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.tools = metaTools;

  return provider;
}

export const meta = createMeta();
