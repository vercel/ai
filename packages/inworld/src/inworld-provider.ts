import {
  NoSuchModelError,
  type ProviderV3,
  type SpeechModelV3,
  type TranscriptionModelV3,
} from '@ai-sdk/provider';
import {
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { InworldSpeechModel } from './inworld-speech-model';
import type { InworldSpeechModelId } from './inworld-speech-options';
import { InworldTranscriptionModel } from './inworld-transcription-model';
import type { InworldTranscriptionModelId } from './inworld-transcription-options';
import { VERSION } from './version';

export interface InworldProvider extends ProviderV3 {
  (
    modelId: InworldSpeechModelId,
    settings?: {},
  ): {
    speech: InworldSpeechModel;
  };

  /**
   * Creates a model for speech generation.
   */
  speech(modelId: InworldSpeechModelId): SpeechModelV3;

  /**
   * Creates a model for speech generation.
   *
   * Narrowed to required: Inworld always provides speech models.
   */
  speechModel(modelId: InworldSpeechModelId): SpeechModelV3;

  /**
   * Creates a model for transcription.
   */
  transcription(modelId?: InworldTranscriptionModelId): TranscriptionModelV3;

  /**
   * Creates a model for transcription.
   *
   * Narrowed to required: Inworld always provides transcription models.
   */
  transcriptionModel(
    modelId?: InworldTranscriptionModelId,
  ): TranscriptionModelV3;
}

export interface InworldProviderSettings {
  /**
   * Base64 API key copied from the Inworld Portal. Sent verbatim as
   * `Authorization: Basic <apiKey>` without re-encoding. Defaults to the
   * `INWORLD_API_KEY` environment variable.
   */
  apiKey?: string;

  /**
   * Base URL for the API calls. Defaults to `https://api.inworld.ai`.
   */
  baseURL?: string;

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

const DEFAULT_BASE_URL = 'https://api.inworld.ai';
const DEFAULT_TRANSCRIPTION_MODEL_ID: InworldTranscriptionModelId =
  'inworld/inworld-stt-1';

/**
 * Create an Inworld provider instance.
 */
export function createInworld(
  options: InworldProviderSettings = {},
): InworldProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? DEFAULT_BASE_URL) ??
    DEFAULT_BASE_URL;

  // Inworld Portal API keys are already Base64-encoded (`key_id:secret`);
  // send them verbatim under `Basic` without encoding a second time.
  const getHeaders = () =>
    withUserAgentSuffix(
      {
        Authorization: `Basic ${loadApiKey({
          apiKey: options.apiKey,
          environmentVariableName: 'INWORLD_API_KEY',
          description: 'Inworld',
        })}`,
        ...options.headers,
      },
      `ai-sdk-inworld/${VERSION}`,
    );

  const createSpeechModel = (modelId: InworldSpeechModelId) =>
    new InworldSpeechModel(modelId, {
      provider: 'inworld.speech',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createTranscriptionModel = (
    modelId: InworldTranscriptionModelId = DEFAULT_TRANSCRIPTION_MODEL_ID,
  ) =>
    new InworldTranscriptionModel(modelId, {
      provider: 'inworld.transcription',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = function (modelId: InworldSpeechModelId) {
    return {
      speech: createSpeechModel(modelId),
    };
  };

  provider.specificationVersion = 'v3' as const;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;

  provider.languageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'languageModel',
      message: 'Inworld does not provide language models through this package',
    });
  };

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'embeddingModel',
      message: 'Inworld does not provide embedding models',
    });
  };
  provider.textEmbeddingModel = provider.embeddingModel;

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'imageModel',
      message: 'Inworld does not provide image models',
    });
  };

  return provider as InworldProvider;
}

/**
 * Default Inworld provider instance.
 */
export const inworld = createInworld();
