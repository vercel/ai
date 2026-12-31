import {
  InvalidArgumentError,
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
  loadOptionalSetting,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { AssemblyAISpeechModel } from './assemblyai-speech-model';
import type { AssemblyAISpeechModelOptions } from './assemblyai-speech-model-options';
import type { AssemblyAISpeechModelId } from './assemblyai-speech-settings';
import { AssemblyAITranscriptionModel } from './assemblyai-transcription-model';
import type { AssemblyAITranscriptionModelOptions } from './assemblyai-transcription-model-options';
import type { AssemblyAITranscriptionModelId } from './assemblyai-transcription-settings';
import { VERSION } from './version';

type AssemblyAITypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { assemblyai?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface AssemblyAIProvider extends ProviderV4 {
  (
    modelId: AssemblyAITranscriptionModelId,
    settings?: {},
  ): {
    transcription: AssemblyAITypedModel<
      AssemblyAITranscriptionModel,
      AssemblyAITranscriptionModelOptions
    >;
  };

  /**
   * Creates a model for transcription.
   */
  transcription(
    modelId: AssemblyAITranscriptionModelId,
  ): AssemblyAITypedModel<
    TranscriptionModelV4,
    AssemblyAITranscriptionModelOptions
  >;

  /**
   * Creates a model for speech generation.
   */
  speech(
    modelId: AssemblyAISpeechModelId,
  ): AssemblyAITypedModel<SpeechModelV4, AssemblyAISpeechModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export type AssemblyAIRegion = 'us' | 'eu';

const REGIONAL_BASE_URLS: Record<
  AssemblyAIRegion,
  {
    baseURL: string;
    streamingBaseURL: string;
    speechBaseURL: string;
  }
> = {
  us: {
    baseURL: 'https://api.assemblyai.com',
    streamingBaseURL: 'wss://streaming.assemblyai.com',
    speechBaseURL: 'https://tts.us.assemblyai.com',
  },
  eu: {
    baseURL: 'https://api.eu.assemblyai.com',
    streamingBaseURL: 'wss://streaming.eu.assemblyai.com',
    speechBaseURL: 'https://tts.eu.assemblyai.com',
  },
};

function resolveBaseURL(
  settingValue: string | undefined,
  defaultValue: string,
  argument: 'baseURL' | 'streamingBaseURL' | 'speechBaseURL',
  environmentVariableName?: string,
): string {
  if (settingValue !== undefined && settingValue.trim() === '') {
    throw new InvalidArgumentError({
      argument,
      message: `${argument} must be a non-empty string.`,
    });
  }

  const resolved = environmentVariableName
    ? loadOptionalSetting({ settingValue, environmentVariableName })
    : settingValue;

  const trimmed = resolved?.trim();
  if (!trimmed) {
    return defaultValue;
  }

  return withoutTrailingSlash(trimmed) ?? defaultValue;
}

export interface AssemblyAIProviderSettings {
  /**
   * API key for authenticating requests. May be a string, promise, or a
   * synchronous/asynchronous callback called before each request.
   */
  apiKey?: Resolvable<string>;

  /**
   * AssemblyAI data residency region (`'us'` or `'eu'`). Defaults to `'us'`.
   * Sets the default hosts for pre-recorded transcription, streaming
   * transcription, and speech generation. Explicit `baseURL`,
   * `streamingBaseURL`, or `speechBaseURL` overrides the regional default.
   */
  region?: AssemblyAIRegion;

  /**
   * Base URL for pre-recorded transcription REST API calls. Defaults to the
   * regional host (`https://api.assemblyai.com` for `'us'`,
   * `https://api.eu.assemblyai.com` for `'eu'`), or the `ASSEMBLYAI_BASE_URL`
   * environment variable.
   */
  baseURL?: string;

  /**
   * Base URL for streaming transcription WebSocket connections. Defaults to the
   * regional streaming host (`wss://streaming.assemblyai.com` for `'us'`,
   * `wss://streaming.eu.assemblyai.com` for `'eu'`).
   */
  streamingBaseURL?: string;

  /**
   * Base URL for text-to-speech API calls. Defaults to the regional TTS host
   * (`https://tts.us.assemblyai.com` for `'us'`, `https://tts.eu.assemblyai.com`
   * for `'eu'`).
   */
  speechBaseURL?: string;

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
   * Custom WebSocket implementation for streaming transcription, e.g. the
   * `ws` package. AssemblyAI authenticates the streaming WebSocket with an
   * `Authorization` header, which the native WebSocket in browsers, Node.js,
   * Deno, and Bun cannot send.
   */
  webSocket?: WebSocketConstructor;
}

/**
 * Create an AssemblyAI provider instance.
 */
export function createAssemblyAI(
  options: AssemblyAIProviderSettings = {},
): AssemblyAIProvider {
  const region = options.region ?? 'us';
  if (region !== 'us' && region !== 'eu') {
    throw new InvalidArgumentError({
      argument: 'region',
      message: `Unsupported AssemblyAI region "${String(region)}". Supported regions are "us" and "eu".`,
    });
  }

  const defaults = REGIONAL_BASE_URLS[region];
  const baseURL = resolveBaseURL(
    options.baseURL,
    defaults.baseURL,
    'baseURL',
    'ASSEMBLYAI_BASE_URL',
  );
  const streamingBaseURL = resolveBaseURL(
    options.streamingBaseURL,
    defaults.streamingBaseURL,
    'streamingBaseURL',
  );
  const speechBaseURL = resolveBaseURL(
    options.speechBaseURL,
    defaults.speechBaseURL,
    'speechBaseURL',
  );

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          authorization: loadApiKey({
            apiKey,
            environmentVariableName: 'ASSEMBLYAI_API_KEY',
            description: 'AssemblyAI',
          }),
          ...options.headers,
        },
        `ai-sdk-assemblyai/${VERSION}`,
      ),
    );

  const createTranscriptionModel = (modelId: AssemblyAITranscriptionModelId) =>
    new AssemblyAITranscriptionModel(modelId, {
      provider: `assemblyai.transcription`,
      // Streaming transcription runs on its own host.
      url: ({ path }) =>
        path === '/v3/ws' ? `${streamingBaseURL}${path}` : `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const createSpeechModel = (modelId: AssemblyAISpeechModelId) =>
    new AssemblyAISpeechModel(modelId, {
      provider: `assemblyai.speech`,
      url: ({ path }) => `${speechBaseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = function (modelId: AssemblyAITranscriptionModelId) {
    return {
      transcription: createTranscriptionModel(modelId),
    };
  };

  provider.specificationVersion = 'v4' as const;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;

  provider.languageModel = () => {
    throw new NoSuchModelError({
      modelId: 'unknown',
      modelType: 'languageModel',
      message: 'AssemblyAI does not provide language models',
    });
  };

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  return provider;
}

/**
 * Default AssemblyAI provider instance.
 */
export const assemblyai = createAssemblyAI();
