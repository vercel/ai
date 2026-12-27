import type { AnthropicLanguageModelOptions } from '@ai-sdk/anthropic/internal';
import {
  NoSuchModelError,
  type Experimental_VideoModelV4,
  type ExtensibleProviderOptions,
  type ImageModelV4,
  type LanguageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolveWith,
  generateId,
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { MiniMaxChatLanguageModel } from './minimax-chat-language-model';
import type {
  MiniMaxChatModelId,
  MiniMaxLanguageModelOptions,
} from './minimax-chat-language-model-options';
import { MiniMaxVideoModel } from './minimax-video-model';
import type { MiniMaxVideoModelOptions } from './minimax-video-model-options';
import type { MiniMaxVideoModelId } from './minimax-video-settings';
import { MiniMaxImageModel } from './minimax-image-model';
import type {
  MiniMaxImageModelId,
  MiniMaxImageModelOptions,
} from './minimax-image-model-options';
import { VERSION } from './version';

export interface MiniMaxProviderSettings {
  /**
   * MiniMax API key. Default value is taken from the `MINIMAX_API_KEY`
   * environment variable.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;
  /**
   * Base URL for the API calls. Defaults to MiniMax's Anthropic-compatible
   * endpoint (`https://api.minimax.io/anthropic/v1`).
   */
  baseURL?: string;
  /**
   * Use a different URL prefix for video generation API calls.
   * The default prefix is `https://api.minimax.io`.
   */
  videoBaseURL?: string;
  /**
   * Image generation endpoint. Defaults to `https://api.minimax.io/v1`.
   */
  imageBaseURL?: string;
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

type MiniMaxChatOptions = Omit<AnthropicLanguageModelOptions, 'serviceTier'> & {
  serviceTier?: MiniMaxLanguageModelOptions['serviceTier'];
};

type MiniMaxTypedLanguageModel = WithProviderOptions<
  LanguageModelV4,
  {
    minimax?: ExtensibleProviderOptions<MiniMaxChatOptions>;
    anthropic?: ExtensibleProviderOptions<AnthropicLanguageModelOptions>;
  }
>;

type MiniMaxTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { minimax?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface MiniMaxProvider extends ProviderV4 {
  /** Creates a MiniMax image generation or editing model. */
  image(
    modelId: MiniMaxImageModelId,
  ): MiniMaxTypedModel<ImageModelV4, MiniMaxImageModelOptions>;
  /** Creates a MiniMax image generation or editing model. */
  imageModel(
    modelId: MiniMaxImageModelId,
  ): MiniMaxTypedModel<ImageModelV4, MiniMaxImageModelOptions>;
  /**
   * Creates a MiniMax model for text generation.
   */
  (modelId: MiniMaxChatModelId): MiniMaxTypedLanguageModel;

  /**
   * Creates a MiniMax language model for text generation.
   */
  languageModel(modelId: MiniMaxChatModelId): MiniMaxTypedLanguageModel;

  /**
   * Creates a MiniMax chat model for text generation.
   */
  chat(modelId: MiniMaxChatModelId): MiniMaxTypedLanguageModel;

  /**
   * Creates a MiniMax video model for video generation.
   */
  video(
    modelId: MiniMaxVideoModelId,
  ): MiniMaxTypedModel<Experimental_VideoModelV4, MiniMaxVideoModelOptions>;

  /**
   * Creates a MiniMax video model for video generation.
   */
  videoModel(
    modelId: MiniMaxVideoModelId,
  ): MiniMaxTypedModel<Experimental_VideoModelV4, MiniMaxVideoModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

const defaultBaseURL = 'https://api.minimax.io/anthropic/v1';
const defaultVideoBaseURL = 'https://api.minimax.io';

export function createMiniMax(
  options: MiniMaxProviderSettings = {},
): MiniMaxProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? defaultBaseURL) ?? defaultBaseURL;

  const videoBaseURL =
    withoutTrailingSlash(options.videoBaseURL ?? defaultVideoBaseURL) ??
    defaultVideoBaseURL;

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          'anthropic-version': '2023-06-01',
          'x-api-key': loadApiKey({
            apiKey,
            environmentVariableName: 'MINIMAX_API_KEY',
            description: 'MiniMax API key',
          }),
          ...options.headers,
        },
        `ai-sdk-minimax/${VERSION}`,
      ),
    );

  const createChatModel = (modelId: MiniMaxChatModelId) =>
    new MiniMaxChatLanguageModel(modelId, {
      provider: 'minimax.messages',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      generateId,
      supportedUrls: () => ({}),
    });

  const getMediaHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'MINIMAX_API_KEY',
            description: 'MiniMax API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-minimax/${VERSION}`,
      ),
    );

  const createVideoModel = (modelId: MiniMaxVideoModelId) =>
    new MiniMaxVideoModel(modelId, {
      provider: 'minimax.video',
      baseURL: videoBaseURL,
      headers: getMediaHeaders,
      fetch: options.fetch,
    });

  const createImageModel = (modelId: MiniMaxImageModelId) =>
    new MiniMaxImageModel(modelId, {
      provider: 'minimax.image',
      baseURL:
        withoutTrailingSlash(options.imageBaseURL) ??
        'https://api.minimax.io/v1',
      headers: getMediaHeaders,
      fetch: options.fetch,
    });

  const provider = (modelId: MiniMaxChatModelId) => createChatModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createChatModel;
  provider.chat = createChatModel;
  provider.video = createVideoModel;
  provider.videoModel = createVideoModel;

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.image = createImageModel;
  provider.imageModel = createImageModel;

  return provider;
}

export const minimax = createMiniMax();
