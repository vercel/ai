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
import { MetaVideoModel } from './meta-video-model';
import { MetaRealtimeModel } from './realtime/meta-realtime-model';
import type { MetaRealtimeModelId } from './realtime/meta-realtime-model-options';
import type {
  MetaVideoModelId,
  MetaVideoModelOptions,
} from './meta-video-model-options';
import { VERSION } from './version';

type MetaTypedVideoModel = WithProviderOptions<
  Experimental_VideoModelV4,
  { meta?: ExtensibleProviderOptions<MetaVideoModelOptions> }
>;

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
   * Creates a Meta model for video generation.
   */
  video(modelId: MetaVideoModelId): MetaTypedVideoModel;

  /**
   * Creates a Meta model for video generation.
   */
  videoModel(modelId: MetaVideoModelId): MetaTypedVideoModel;

  /**
   * Creates a Meta speech-to-speech model for realtime voice conversations
   * over a server-owned WebSocket.
   */
  experimental_realtime(modelId: MetaRealtimeModelId): MetaRealtimeModel;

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
  const getApiKey = () =>
    resolveWith(options.apiKey, apiKey =>
      loadApiKey({
        apiKey,
        environmentVariableName: 'META_API_KEY',
        description: 'Meta Model API key',
      }),
    );
  const getAuthHeaders = () =>
    resolveWith(getApiKey(), apiKey => ({
      Authorization: `Bearer ${apiKey}`,
      ...options.headers,
    }));
  const getHeaders = () =>
    resolveWith(getAuthHeaders(), headers =>
      withUserAgentSuffix(headers, `ai-sdk-meta/${VERSION}`),
    );

  const createResponsesModel = (modelId: MetaResponsesModelId) =>
    new MetaResponsesLanguageModel(modelId, {
      provider: 'meta.responses',
      baseURL,
      headers: getAuthHeaders,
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

  const createVideoModel = (modelId: MetaVideoModelId): MetaTypedVideoModel =>
    new MetaVideoModel(modelId, {
      provider: 'meta.video',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  // Muse Realtime Voice authenticates in the session handshake, not a header.
  const createRealtimeModel = (modelId: MetaRealtimeModelId) =>
    new MetaRealtimeModel(modelId, {
      provider: 'meta.realtime',
      baseURL,
      apiKey: getApiKey,
      headers: () =>
        withUserAgentSuffix({ ...options.headers }, `ai-sdk-meta/${VERSION}`),
    });

  const provider = (modelId: MetaResponsesModelId) =>
    createResponsesModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createResponsesModel;
  provider.responses = createResponsesModel;
  provider.imageModel = createImageModel;
  provider.image = createImageModel;
  provider.videoModel = createVideoModel;
  provider.video = createVideoModel;
  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.experimental_realtime = createRealtimeModel;
  provider.tools = metaTools;

  return provider;
}

export const meta = createMeta();
