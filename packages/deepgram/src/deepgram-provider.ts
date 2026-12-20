import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type TranscriptionModelV4,
  type SpeechModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  loadApiKey,
  withUserAgentSuffix,
  type FetchFunction,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { DeepgramTranscriptionModel } from './deepgram-transcription-model';
import type { DeepgramTranscriptionModelOptions } from './deepgram-transcription-model-options';
import type { DeepgramTranscriptionModelId } from './deepgram-transcription-options';
import { DeepgramSpeechModel } from './deepgram-speech-model';
import type { DeepgramSpeechModelOptions } from './deepgram-speech-model-options';
import type { DeepgramSpeechModelId } from './deepgram-speech-options';
import { VERSION } from './version';

type DeepgramTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { deepgram?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface DeepgramProvider extends ProviderV4 {
  (
    modelId: DeepgramTranscriptionModelId,
    settings?: {},
  ): {
    transcription: DeepgramTypedModel<
      DeepgramTranscriptionModel,
      DeepgramTranscriptionModelOptions
    >;
  };

  /**
   * Creates a model for transcription.
   */
  transcription(
    modelId: DeepgramTranscriptionModelId,
  ): DeepgramTypedModel<
    TranscriptionModelV4,
    DeepgramTranscriptionModelOptions
  >;

  /**
   * Creates a model for speech generation.
   */
  speech(
    modelId: DeepgramSpeechModelId,
  ): DeepgramTypedModel<SpeechModelV4, DeepgramSpeechModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export interface DeepgramProviderSettings {
  /**
   * API key for authenticating requests. May be a string, promise, or a
   * synchronous/asynchronous callback called before each request.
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

  /** Custom WebSocket implementation for streaming transcription and speech. */
  webSocket?: WebSocketConstructor;
}

/**
 * Create an Deepgram provider instance.
 */
export function createDeepgram(
  options: DeepgramProviderSettings = {},
): DeepgramProvider {
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          authorization: `Token ${loadApiKey({
            apiKey,
            environmentVariableName: 'DEEPGRAM_API_KEY',
            description: 'Deepgram',
          })}`,
          ...options.headers,
        },
        `ai-sdk-deepgram/${VERSION}`,
      ),
    );

  const createTranscriptionModel = (modelId: DeepgramTranscriptionModelId) =>
    new DeepgramTranscriptionModel(modelId, {
      provider: `deepgram.transcription`,
      url: ({ path }) => `https://api.deepgram.com${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const createSpeechModel = (modelId: DeepgramSpeechModelId) =>
    new DeepgramSpeechModel(modelId, {
      provider: `deepgram.speech`,
      url: ({ path }) => `https://api.deepgram.com${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const provider = function (modelId: DeepgramTranscriptionModelId) {
    return {
      transcription: createTranscriptionModel(modelId),
    };
  };

  provider.specificationVersion = 'v4' as const;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;

  // Required ProviderV4 methods that are not supported
  provider.languageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'languageModel',
      message: 'Deepgram does not provide language models',
    });
  };

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'embeddingModel',
      message: 'Deepgram does not provide text embedding models',
    });
  };
  provider.textEmbeddingModel = provider.embeddingModel;

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'imageModel',
      message: 'Deepgram does not provide image models',
    });
  };

  return provider;
}

/**
 * Default Deepgram provider instance.
 */
export const deepgram = createDeepgram();
