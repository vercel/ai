import {
  type Experimental_RealtimeFactoryV4 as RealtimeFactoryV4,
  type Experimental_RealtimeFactoryV4GetTokenOptions as RealtimeFactoryV4GetTokenOptions,
  type Experimental_VideoModelV4,
  type Experimental_BatchV4 as BatchV4,
  type ExtensibleProviderOptions,
  type FilesV4,
  type ImageModelV4,
  type LanguageModelV4,
  NoSuchModelError,
  type ProviderV4,
  type SpeechModelV4,
  type TranscriptionModelV4,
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
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { XaiImageModel } from './xai-image-model';
import type { XaiImageModelOptions } from './xai-image-model-options';
import type { XaiImageModelId } from './xai-image-settings';
import { XaiBatch } from './xai-batch';
import { XaiResponsesLanguageModel } from './responses/xai-responses-language-model';
import type {
  XaiLanguageModelResponsesOptions,
  XaiResponsesModelId,
} from './responses/xai-responses-language-model-options';
import type {
  XaiImageModelProviderOptions,
  XaiModelProviderOptions,
} from './xai-provider-options';
import { XaiRealtimeModel } from './realtime/xai-realtime-model';
import { xaiTools } from './tool';
import { VERSION } from './version';
import { XaiFiles } from './files/xai-files';
import { XaiVideoModel } from './xai-video-model';
import type { XaiVideoModelOptions } from './xai-video-model-options';
import type { XaiVideoModelId } from './xai-video-settings';
import { xaiDefaultAudioModelId } from './xai-model-catalog';
import { XaiSpeechModel } from './xai-speech-model';
import type { XaiSpeechModelOptions } from './xai-speech-model-options';
import { XaiTranscriptionModel } from './xai-transcription-model';
import type {
  XaiTranscriptionModelId,
  XaiTranscriptionModelOptions,
} from './xai-transcription-model-options';

type XaiLanguageModel<MODEL_ID extends string = string> = WithProviderOptions<
  LanguageModelV4,
  { xai?: XaiModelProviderOptions<XaiLanguageModelResponsesOptions, MODEL_ID> }
>;

type XaiTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { xai?: ExtensibleProviderOptions<OPTIONS> }
>;

type XaiTypedImageModel<MODEL_ID extends string = string> = WithProviderOptions<
  ImageModelV4,
  { xai?: XaiImageModelProviderOptions<XaiImageModelOptions, MODEL_ID> }
>;

export interface XaiProvider extends ProviderV4 {
  <MODEL_ID extends XaiResponsesModelId>(
    modelId: MODEL_ID,
  ): XaiLanguageModel<MODEL_ID>;

  /**
   * Creates an Xai language model for text generation.
   */
  languageModel<MODEL_ID extends XaiResponsesModelId>(
    modelId: MODEL_ID,
  ): XaiLanguageModel<MODEL_ID>;

  /**
   * Creates an Xai responses model for text generation.
   */
  responses: <MODEL_ID extends XaiResponsesModelId>(
    modelId: MODEL_ID,
  ) => XaiLanguageModel<MODEL_ID>;

  /**
   * Returns a BatchV4 interface for processing batches with xAI.
   */
  experimental_batch(): BatchV4<{
    text: XaiResponsesModelId;
    image: XaiImageModelId;
  }>;

  /**
   * Creates an Xai image model for image generation.
   */
  image<MODEL_ID extends XaiImageModelId>(
    modelId: MODEL_ID,
  ): XaiTypedImageModel<MODEL_ID>;

  /**
   * Creates an Xai image model for image generation.
   */
  imageModel<MODEL_ID extends XaiImageModelId>(
    modelId: MODEL_ID,
  ): XaiTypedImageModel<MODEL_ID>;

  /**
   * Creates an Xai video model for video generation.
   */
  video(
    modelId: XaiVideoModelId,
  ): XaiTypedModel<Experimental_VideoModelV4, XaiVideoModelOptions>;

  /**
   * Creates an Xai video model for video generation.
   */
  videoModel(
    modelId: XaiVideoModelId,
  ): XaiTypedModel<Experimental_VideoModelV4, XaiVideoModelOptions>;

  experimental_realtime: RealtimeFactoryV4;

  /**
   * Creates an xAI model for speech generation (text-to-speech).
   */
  speech(): XaiTypedModel<SpeechModelV4, XaiSpeechModelOptions>;

  /**
   * Creates an xAI model for speech generation (text-to-speech).
   */
  speechModel(): XaiTypedModel<SpeechModelV4, XaiSpeechModelOptions>;

  /**
   * Creates an xAI model for speech-to-text transcription.
   * When `modelId` is omitted, xAI's default transcription model is used.
   */
  transcription(
    modelId?: XaiTranscriptionModelId,
  ): XaiTypedModel<TranscriptionModelV4, XaiTranscriptionModelOptions>;

  /**
   * Creates an xAI model for speech-to-text transcription.
   * When `modelId` is omitted, xAI's default transcription model is used.
   */
  transcriptionModel(
    modelId?: XaiTranscriptionModelId,
  ): XaiTypedModel<TranscriptionModelV4, XaiTranscriptionModelOptions>;

  /**
   * Returns the xAI files interface for uploading files.
   */
  files(): FilesV4;

  /**
   * Server-side agentic tools for use with the responses API.
   */
  tools: typeof xaiTools;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export interface XaiProviderSettings {
  /**
   * Base URL for the xAI API calls.
   */
  baseURL?: string;

  /**
   * API key for authenticating requests.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;

  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  /**
   * Custom WebSocket implementation. Required in runtimes whose native
   * WebSocket constructor does not support headers for xAI streaming STT.
   */
  webSocket?: WebSocketConstructor;
}

export function createXai(options: XaiProviderSettings = {}): XaiProvider {
  const baseURL = withoutTrailingSlash(
    options.baseURL ?? 'https://api.x.ai/v1',
  );
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'XAI_API_KEY',
            description: 'xAI API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-xai/${VERSION}`,
      ),
    );

  const createResponsesLanguageModel = (modelId: XaiResponsesModelId) => {
    return new XaiResponsesLanguageModel(modelId, {
      provider: 'xai.responses',
      baseURL,
      headers: getHeaders,
      generateId,
      fetch: options.fetch,
    });
  };

  const createImageModel = (modelId: XaiImageModelId) => {
    return new XaiImageModel(modelId, {
      provider: 'xai.image',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  const createVideoModel = (modelId: XaiVideoModelId) => {
    return new XaiVideoModel(modelId, {
      provider: 'xai.video',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  const createRealtimeModel = (modelId: string) => {
    return new XaiRealtimeModel(modelId, {
      provider: 'xai.realtime',
      baseURL: baseURL ?? 'https://api.x.ai/v1',
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  const createSpeechModel = () => {
    return new XaiSpeechModel(xaiDefaultAudioModelId, {
      provider: 'xai.speech',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  const createTranscriptionModel = (
    modelId: XaiTranscriptionModelId = xaiDefaultAudioModelId,
  ) => {
    return new XaiTranscriptionModel(modelId, {
      provider: 'xai.transcription',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });
  };

  const experimentalRealtimeFactory = Object.assign(
    (modelId: string) => createRealtimeModel(modelId),
    {
      getToken: async (tokenOptions: RealtimeFactoryV4GetTokenOptions) => {
        const model = createRealtimeModel(tokenOptions.model);
        const secret = await model.doCreateClientSecret({
          sessionConfig: tokenOptions.sessionConfig,
          expiresAfterSeconds: tokenOptions.expiresAfterSeconds,
        });

        return {
          token: secret.token,
          url: secret.url,
          expiresAt: secret.expiresAt,
        };
      },
    },
  ) as RealtimeFactoryV4;

  const createFiles = () =>
    new XaiFiles({
      provider: 'xai.files',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createBatch = () =>
    new XaiBatch({
      provider: 'xai.batch',
      config: {
        provider: 'xai.responses',
        baseURL,
        headers: getHeaders,
        generateId,
        fetch: options.fetch,
      },
    });

  const provider = (modelId: XaiResponsesModelId) =>
    createResponsesLanguageModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createResponsesLanguageModel;
  provider.responses = createResponsesLanguageModel;
  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.imageModel = createImageModel;
  provider.image = createImageModel;
  provider.videoModel = createVideoModel;
  provider.video = createVideoModel;
  provider.experimental_realtime = experimentalRealtimeFactory;
  provider.speechModel = createSpeechModel;
  provider.speech = createSpeechModel;
  provider.transcriptionModel = createTranscriptionModel;
  provider.transcription = createTranscriptionModel;
  provider.files = createFiles;
  provider.experimental_batch = createBatch;
  provider.tools = xaiTools;

  return provider;
}

export const xai = createXai();
