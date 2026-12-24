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
import { ElevenLabsTranscriptionModel } from './elevenlabs-transcription-model';
import type { ElevenLabsTranscriptionModelOptions } from './elevenlabs-transcription-model-options';
import type { ElevenLabsTranscriptionModelId } from './elevenlabs-transcription-options';
import { ElevenLabsSpeechModel } from './elevenlabs-speech-model';
import type { ElevenLabsSpeechModelOptions } from './elevenlabs-speech-model-options';
import type { ElevenLabsSpeechModelId } from './elevenlabs-speech-options';
import { VERSION } from './version';

type ElevenLabsTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { elevenlabs?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface ElevenLabsProvider extends ProviderV4 {
  (
    modelId: ElevenLabsTranscriptionModelId,
    settings?: {},
  ): {
    transcription: ElevenLabsTypedModel<
      ElevenLabsTranscriptionModel,
      Partial<ElevenLabsTranscriptionModelOptions>
    >;
  };

  /**
   * Creates a model for transcription.
   */
  transcription(
    modelId: ElevenLabsTranscriptionModelId,
  ): ElevenLabsTypedModel<
    TranscriptionModelV4,
    Partial<ElevenLabsTranscriptionModelOptions>
  >;

  /**
   * Creates a model for speech generation.
   */
  speech(
    modelId: ElevenLabsSpeechModelId,
  ): ElevenLabsTypedModel<SpeechModelV4, ElevenLabsSpeechModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export interface ElevenLabsProviderSettings {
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

  /**
   * Custom WebSocket implementation. Required in runtimes whose native
   * WebSocket constructor does not support headers, for realtime
   * transcription and streaming speech.
   */
  webSocket?: WebSocketConstructor;
}

/**
 * Create an ElevenLabs provider instance.
 */
export function createElevenLabs(
  options: ElevenLabsProviderSettings = {},
): ElevenLabsProvider {
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          'xi-api-key': loadApiKey({
            apiKey,
            environmentVariableName: 'ELEVENLABS_API_KEY',
            description: 'ElevenLabs',
          }),
          ...options.headers,
        },
        `ai-sdk-elevenlabs/${VERSION}`,
      ),
    );

  const createTranscriptionModel = (modelId: ElevenLabsTranscriptionModelId) =>
    new ElevenLabsTranscriptionModel(modelId, {
      provider: `elevenlabs.transcription`,
      url: ({ path }) => `https://api.elevenlabs.io${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const createSpeechModel = (modelId: ElevenLabsSpeechModelId) =>
    new ElevenLabsSpeechModel(modelId, {
      provider: `elevenlabs.speech`,
      url: ({ path }) => `https://api.elevenlabs.io${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const provider = function (modelId: ElevenLabsTranscriptionModelId) {
    return {
      transcription: createTranscriptionModel(modelId),
    };
  };

  provider.specificationVersion = 'v4' as const;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;

  provider.languageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'languageModel',
      message: 'ElevenLabs does not provide language models',
    });
  };

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'embeddingModel',
      message: 'ElevenLabs does not provide embedding models',
    });
  };
  provider.textEmbeddingModel = provider.embeddingModel;

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'imageModel',
      message: 'ElevenLabs does not provide image models',
    });
  };

  return provider;
}

/**
 * Default ElevenLabs provider instance.
 */
export const elevenLabs = createElevenLabs();
