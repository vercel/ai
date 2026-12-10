import type {
  EmbeddingModelV4,
  ExtensibleProviderOptions,
  ImageModelV4,
  LanguageModelV4,
  ProviderV4,
  WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import {
  OpenAICompatibleChatLanguageModel,
  type OpenAICompatibleChatConfig,
} from './chat/openai-compatible-chat-language-model';
import type { OpenAICompatibleLanguageModelChatOptions } from './chat/openai-compatible-chat-language-model-options';
import type { MetadataExtractor } from './chat/openai-compatible-metadata-extractor';
import { OpenAICompatibleCompletionLanguageModel } from './completion/openai-compatible-completion-language-model';
import type { OpenAICompatibleLanguageModelCompletionOptions } from './completion/openai-compatible-completion-language-model-options';
import { OpenAICompatibleEmbeddingModel } from './embedding/openai-compatible-embedding-model';
import type { OpenAICompatibleEmbeddingModelOptions } from './embedding/openai-compatible-embedding-model-options';
import { OpenAICompatibleImageModel } from './image/openai-compatible-image-model';
import type { OpenAICompatibleImageModelOptions } from './image/openai-compatible-image-model-options';
import { VERSION } from './version';

type OpenAICompatibleModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { openaiCompatible?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface OpenAICompatibleProvider<
  CHAT_MODEL_IDS extends string = string,
  COMPLETION_MODEL_IDS extends string = string,
  EMBEDDING_MODEL_IDS extends string = string,
  IMAGE_MODEL_IDS extends string = string,
> extends ProviderV4 {
  (
    modelId: CHAT_MODEL_IDS,
  ): OpenAICompatibleModel<
    LanguageModelV4,
    OpenAICompatibleLanguageModelChatOptions
  >;

  languageModel(
    modelId: CHAT_MODEL_IDS,
    config?: Partial<OpenAICompatibleChatConfig>,
  ): OpenAICompatibleModel<
    LanguageModelV4,
    OpenAICompatibleLanguageModelChatOptions
  >;

  chatModel(
    modelId: CHAT_MODEL_IDS,
  ): OpenAICompatibleModel<
    LanguageModelV4,
    OpenAICompatibleLanguageModelChatOptions
  >;

  completionModel(
    modelId: COMPLETION_MODEL_IDS,
  ): OpenAICompatibleModel<
    LanguageModelV4,
    OpenAICompatibleLanguageModelCompletionOptions
  >;

  embeddingModel(
    modelId: EMBEDDING_MODEL_IDS,
  ): OpenAICompatibleModel<
    EmbeddingModelV4,
    OpenAICompatibleEmbeddingModelOptions
  >;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(
    modelId: EMBEDDING_MODEL_IDS,
  ): OpenAICompatibleModel<
    EmbeddingModelV4,
    OpenAICompatibleEmbeddingModelOptions
  >;

  imageModel(
    modelId: IMAGE_MODEL_IDS,
  ): OpenAICompatibleModel<ImageModelV4, OpenAICompatibleImageModelOptions>;
}

export interface OpenAICompatibleProviderSettings {
  /**
   * Base URL for the API calls.
   */
  baseURL: string;

  /**
   * Provider name.
   */
  name: string;

  /**
   * API key for authenticating requests. If specified, adds an `Authorization`
   * header to request headers with the value `Bearer <apiKey>`. This will be added
   * before any headers potentially specified in the `headers` option.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;

  /**
   * Optional custom headers to include in requests. These will be added to request headers
   * after any headers potentially added by use of the `apiKey` option.
   */
  headers?: Record<string, string>;

  /**
   * Optional custom url query parameters to include in request urls.
   */
  queryParams?: Record<string, string>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  /**
   * Include usage information in streaming responses.
   */
  includeUsage?: boolean;

  /**
   * Whether the provider supports structured outputs in chat models.
   */
  supportsStructuredOutputs?: boolean;

  /**
   * Whether chat models support multi-part content in tool results.
   *
   * Enable this for providers that extend the OpenAI Chat Completions API with
   * structured tool-result content. Defaults to `false`.
   */
  supportsMultiPartToolContent?: boolean;

  /**
   * Optional function to transform the request body before sending it to the API.
   * This is useful for proxy providers that may require a different request format
   * than the official OpenAI API.
   * The optional warnings array can be used to report request transformations.
   */
  transformRequestBody?: OpenAICompatibleChatConfig['transformRequestBody'];

  /**
   * Optional metadata extractor to capture provider-specific metadata from API responses.
   * This is useful for extracting non-standard fields, experimental features,
   * or provider-specific metrics from both streaming and non-streaming responses.
   */
  metadataExtractor?: MetadataExtractor;

  /**
   * The supported URLs for chat models.
   */
  supportedUrls?: OpenAICompatibleChatConfig['supportedUrls'];

  /**
   * Optional usage converter for providers with token accounting semantics that
   * differ from the default OpenAI-compatible shape.
   */
  convertUsage?: OpenAICompatibleChatConfig['convertUsage'];
}

/**
 * Create an OpenAICompatible provider instance.
 */
export function createOpenAICompatible<
  CHAT_MODEL_IDS extends string,
  COMPLETION_MODEL_IDS extends string,
  EMBEDDING_MODEL_IDS extends string,
  IMAGE_MODEL_IDS extends string,
>(
  options: OpenAICompatibleProviderSettings,
): OpenAICompatibleProvider<
  CHAT_MODEL_IDS,
  COMPLETION_MODEL_IDS,
  EMBEDDING_MODEL_IDS,
  IMAGE_MODEL_IDS
> {
  const baseURL = withoutTrailingSlash(options.baseURL);
  const providerName = options.name;

  interface CommonModelConfig {
    provider: string;
    url: ({ path }: { path: string }) => string;
    headers: Resolvable<Record<string, string>>;
    fetch?: FetchFunction;
  }

  const configuredApiKey = options.apiKey;
  const headers = { ...options.headers };

  const getHeaders = () =>
    resolveWith(configuredApiKey, apiKey =>
      withUserAgentSuffix(
        { ...(apiKey && { Authorization: `Bearer ${apiKey}` }), ...headers },
        `ai-sdk-openai-compatible/${VERSION}`,
      ),
    );

  const getCommonModelConfig = (modelType: string): CommonModelConfig => ({
    provider: `${providerName}.${modelType}`,
    url: ({ path }) => {
      const url = new URL(`${baseURL}${path}`);
      if (options.queryParams) {
        url.search = new URLSearchParams(options.queryParams).toString();
      }
      return url.toString();
    },
    headers: getHeaders,
    fetch: options.fetch,
  });

  const createLanguageModel = (modelId: CHAT_MODEL_IDS) =>
    createChatModel(modelId);

  const createChatModel = (modelId: CHAT_MODEL_IDS) =>
    new OpenAICompatibleChatLanguageModel(modelId, {
      ...getCommonModelConfig('chat'),
      includeUsage: options.includeUsage,
      supportsStructuredOutputs: options.supportsStructuredOutputs,
      supportsMultiPartToolContent: options.supportsMultiPartToolContent,
      supportedUrls: options.supportedUrls,
      transformRequestBody: options.transformRequestBody,
      metadataExtractor: options.metadataExtractor,
      convertUsage: options.convertUsage,
    });

  const createCompletionModel = (modelId: COMPLETION_MODEL_IDS) =>
    new OpenAICompatibleCompletionLanguageModel(modelId, {
      ...getCommonModelConfig('completion'),
      includeUsage: options.includeUsage,
    });

  const createEmbeddingModel = (modelId: EMBEDDING_MODEL_IDS) =>
    new OpenAICompatibleEmbeddingModel(modelId, {
      ...getCommonModelConfig('embedding'),
    });

  const createImageModel = (modelId: IMAGE_MODEL_IDS) =>
    new OpenAICompatibleImageModel(modelId, getCommonModelConfig('image'));

  const provider = (modelId: CHAT_MODEL_IDS) => createLanguageModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.chatModel = createChatModel;
  provider.completionModel = createCompletionModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.imageModel = createImageModel;

  return provider;
}
