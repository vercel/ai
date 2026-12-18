import {
  InvalidArgumentError,
  type EmbeddingModelV4,
  type Experimental_BatchV4 as BatchV4,
  type Experimental_DecisionModelV4 as DecisionModelV4,
  type Experimental_ExtractionModelV4 as ExtractionModelV4,
  type Experimental_VideoModelV4,
  type ExtensibleProviderOptions,
  type FilesV4,
  type ImageModelV4,
  type LanguageModelV4,
  type ProviderV4,
  type Experimental_RealtimeFactoryV4 as RealtimeFactoryV4,
  type Experimental_RealtimeFactoryV4GetTokenOptions as RealtimeFactoryV4GetTokenOptions,
  type SpeechModelV4,
  type Experimental_SpeechTranslationModelV4 as SpeechTranslationModelV4,
  type TranscriptionModelV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  generateId,
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { Experimental_ExtractionLanguageModel as ExtractionLanguageModel } from '@ai-sdk/provider-utils/experimental-extraction';
import { DecisionGoogleModel } from './google-decision-model';
import type {
  GoogleDecisionModelId,
  GoogleDecisionModelOptions,
} from './google-decision-model-options';
import { VERSION } from './version';
import { GoogleEmbeddingModel } from './google-embedding-model';
import type {
  GoogleEmbeddingModelId,
  GoogleEmbeddingModelOptions,
} from './google-embedding-model-options';
import { GoogleBatch } from './google-batch';
import { GoogleLanguageModel } from './google-language-model';
import { getGoogleLanguageModelEntry } from './google-model-catalog';
import type {
  GoogleLanguageModelOptions,
  GoogleModelId,
} from './google-language-model-options';
import type { GoogleModelProviderOptions } from './google-provider-options';
import { googleTools } from './google-tools';

import type {
  GoogleImageSettings,
  GoogleImageModelId,
} from './google-image-settings';
import { GoogleImageModel } from './google-image-model';
import type { GoogleImageModelOptions } from './google-image-model-options';
import { GoogleFiles } from './google-files';
import { googleFilesUrlPattern } from './google-supported-file-url';
import { GoogleVideoModel } from './google-video-model';
import type { GoogleVideoModelId } from './google-video-settings';
import type { GoogleVideoModelOptions } from './google-video-model-options';
import { GoogleSpeechModel } from './google-speech-model';
import type {
  GoogleSpeechModelId,
  GoogleSpeechModelOptions,
} from './google-speech-model-options';
import { GoogleInteractionsLanguageModel } from './interactions/google-interactions-language-model';
import type {
  GoogleInteractionsModelId,
  GoogleLanguageModelInteractionsOptions,
} from './interactions/google-interactions-language-model-options';
import type { GoogleInteractionsAgentName } from './interactions/google-interactions-agent';
import { GoogleRealtimeModel } from './realtime/google-realtime-model';
import type {
  GoogleRealtimeModelId,
  GoogleRealtimeOptions,
} from './realtime/google-realtime-model-options';
import { GoogleInteractionsRealtimeModel } from './realtime/interactions/google-interactions-realtime-model';
import { GoogleTranscriptionModel } from './transcription/google-transcription-model';
import type {
  GoogleTranscriptionModelId,
  GoogleTranscriptionModelOptions,
} from './transcription/google-transcription-model-options';
import { GoogleSpeechTranslationModel } from './speech-translation/google-speech-translation-model';
import type {
  GoogleSpeechTranslationModelId,
  GoogleSpeechTranslationModelOptions,
} from './speech-translation/google-speech-translation-model-options';

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

type GoogleTypedLanguageModel<
  OPTIONS,
  MODEL_ID extends string = string,
> = WithProviderOptions<
  LanguageModelV4,
  { google?: GoogleModelProviderOptions<OPTIONS, MODEL_ID> }
>;

type GoogleTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { google?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface GoogleProvider extends ProviderV4 {
  <MODEL_ID extends GoogleModelId>(
    modelId: MODEL_ID,
  ): GoogleTypedLanguageModel<GoogleLanguageModelOptions, MODEL_ID>;

  languageModel<MODEL_ID extends GoogleModelId>(
    modelId: MODEL_ID,
  ): GoogleTypedLanguageModel<GoogleLanguageModelOptions, MODEL_ID>;

  chat<MODEL_ID extends GoogleModelId>(
    modelId: MODEL_ID,
  ): GoogleTypedLanguageModel<GoogleLanguageModelOptions, MODEL_ID>;

  /** Creates an experimental model using the Gemini Decisions API. */
  decisionModel(
    modelId: GoogleDecisionModelId,
  ): GoogleTypedModel<DecisionModelV4, GoogleDecisionModelOptions>;
  /** @deprecated Use `decisionModel` instead. */
  evaluationModel(
    modelId: GoogleDecisionModelId,
  ): GoogleTypedModel<
    DecisionModelV4 & { doEvaluate: DecisionModelV4['doDecide'] },
    GoogleDecisionModelOptions
  >;

  /** Creates an experimental typed field extraction model using Gemini. */
  extractionModel<MODEL_ID extends GoogleModelId>(
    modelId: MODEL_ID,
  ): WithProviderOptions<
    ExtractionModelV4,
    {
      google?: GoogleModelProviderOptions<GoogleLanguageModelOptions, MODEL_ID>;
    }
  >;

  experimental_batch(): BatchV4<{
    text: GoogleModelId;
    image: GoogleImageModelId;
  }>;

  /**
   * Creates a model for image generation.
   */
  image(
    modelId: GoogleImageModelId,
    settings?: GoogleImageSettings,
  ): GoogleTypedModel<ImageModelV4, GoogleImageModelOptions>;

  /**
   * @deprecated Use `chat()` instead.
   */
  generativeAI<MODEL_ID extends GoogleModelId>(
    modelId: MODEL_ID,
  ): GoogleTypedLanguageModel<GoogleLanguageModelOptions, MODEL_ID>;

  /**
   * Creates a model for text embeddings.
   */
  embedding(
    modelId: GoogleEmbeddingModelId,
  ): GoogleTypedModel<EmbeddingModelV4, GoogleEmbeddingModelOptions>;

  /**
   * Creates a model for text embeddings.
   */
  embeddingModel(
    modelId: GoogleEmbeddingModelId,
  ): GoogleTypedModel<EmbeddingModelV4, GoogleEmbeddingModelOptions>;

  /**
   * @deprecated Use `embedding` instead.
   */
  textEmbedding(
    modelId: GoogleEmbeddingModelId,
  ): GoogleTypedModel<EmbeddingModelV4, GoogleEmbeddingModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(
    modelId: GoogleEmbeddingModelId,
  ): GoogleTypedModel<EmbeddingModelV4, GoogleEmbeddingModelOptions>;

  /**
   * Creates a model for video generation.
   */
  video(
    modelId: GoogleVideoModelId,
  ): GoogleTypedModel<Experimental_VideoModelV4, GoogleVideoModelOptions>;

  /**
   * Creates a model for video generation.
   */
  videoModel(
    modelId: GoogleVideoModelId,
  ): GoogleTypedModel<Experimental_VideoModelV4, GoogleVideoModelOptions>;

  /**
   * Creates a model for streaming speech translation.
   */
  speechTranslation(
    modelId: GoogleSpeechTranslationModelId,
  ): GoogleTypedModel<
    SpeechTranslationModelV4,
    GoogleSpeechTranslationModelOptions
  >;

  /**
   * @deprecated Use `speechTranslation` instead.
   */
  translation(
    modelId: GoogleSpeechTranslationModelId,
  ): GoogleTypedModel<
    SpeechTranslationModelV4,
    GoogleSpeechTranslationModelOptions
  >;

  /**
   * Creates a model for streaming speech translation.
   */
  speechTranslationModel(
    modelId: GoogleSpeechTranslationModelId,
  ): GoogleTypedModel<
    SpeechTranslationModelV4,
    GoogleSpeechTranslationModelOptions
  >;

  /**
   * Creates a model for speech generation (text-to-speech).
   */
  speech(
    modelId: GoogleSpeechModelId,
  ): GoogleTypedModel<SpeechModelV4, GoogleSpeechModelOptions>;

  /**
   * Creates a model for speech generation (text-to-speech).
   */
  speechModel(
    modelId: GoogleSpeechModelId,
  ): GoogleTypedModel<SpeechModelV4, GoogleSpeechModelOptions>;

  /**
   * Creates a model for transcription (speech-to-text). Unary models
   * (e.g. `gemini-3.5-transcribe`) transcribe audio files; live models
   * (e.g. `gemini-3.5-transcribe-live`) stream transcription over the
   * Gemini Live API WebSocket via `streamTranscription`.
   */
  transcription(
    modelId: GoogleTranscriptionModelId,
  ): GoogleTypedModel<TranscriptionModelV4, GoogleTranscriptionModelOptions>;

  /**
   * Creates a model for transcription (speech-to-text).
   */
  transcriptionModel(
    modelId: GoogleTranscriptionModelId,
  ): GoogleTypedModel<TranscriptionModelV4, GoogleTranscriptionModelOptions>;

  files(): FilesV4;

  /**
   * Creates a language model targeting the Gemini Interactions API
   * (`POST /v1beta/interactions`). Pass:
   *   - a model ID (string),
   *   - `{ agent: <name> }` to use a known Gemini agent preset, or
   *   - `{ managedAgent: <name> }` to use a user-defined agent created via
   *     the `/v1beta/agents` endpoint.
   */
  interactions<
    MODEL_ID extends
      | GoogleInteractionsModelId
      | { agent: GoogleInteractionsAgentName }
      | { managedAgent: string },
  >(
    modelIdOrAgent: MODEL_ID,
  ): GoogleTypedLanguageModel<
    GoogleLanguageModelInteractionsOptions,
    MODEL_ID extends string ? MODEL_ID : string
  >;

  experimental_realtime: GoogleRealtimeFactory;

  tools: typeof googleTools;
}

/**
 * Realtime factory: returns a Gemini Live API (BidiGenerateContent) model by
 * default, or a Gemini Live Interactions API model for
 * `{ api: 'interactions' }`. `getToken` mints Live API client secrets.
 */
export interface GoogleRealtimeFactory extends RealtimeFactoryV4 {
  (
    modelId: GoogleRealtimeModelId,
    options: GoogleRealtimeOptions & { api: 'interactions' },
  ): GoogleInteractionsRealtimeModel;
  (
    modelId: GoogleRealtimeModelId,
    options?: { api?: 'live' },
  ): GoogleRealtimeModel;
}

export interface GoogleProviderSettings {
  /** Settings for downloading JSON Lines batch results. */
  batchResultDownloads?: {
    /** Maximum UTF-8 bytes per row, excluding LF. Defaults to 64 MiB. */
    maxLineBytes?: number;
  };

  /**
   * Use a different URL prefix for API calls, e.g. to use proxy servers.
   * The default prefix is `https://generativelanguage.googleapis.com/v1beta`.
   */
  baseURL?: string;

  /**
   * API key that is being send using the `x-goog-api-key` header.
   * It defaults to the `GOOGLE_GENERATIVE_AI_API_KEY` environment variable.
   */
  apiKey?: Resolvable<string>;

  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string | undefined>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  /**
   * Optional function to generate a unique ID for each request.
   */
  generateId?: () => string;

  /**
   * Custom WebSocket implementation. This is useful for testing or for
   * runtimes that need a WebSocket constructor with header support.
   */
  webSocket?: WebSocketConstructor;

  /**
   * Custom provider name
   * Defaults to 'google.generative-ai'.
   */
  name?: string;
}

const supportedExternalUrlMediaTypes = [
  'text/html',
  'text/css',
  'text/plain',
  'text/xml',
  'text/csv',
  'text/rtf',
  'text/javascript',
  'application/json',
  'application/pdf',
  'image/bmp',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/mpeg',
  'video/quicktime',
  'video/avi',
  'video/x-flv',
  'video/mpg',
  'video/webm',
  'video/wmv',
  'video/3gpp',
];

const externalHttpsUrlPattern = /^https:\/\/.*$/;

/**
 * Create a Google provider instance.
 */
export function createGoogle(
  options: GoogleProviderSettings = {},
): GoogleProvider {
  const baseURL = withoutTrailingSlash(options.baseURL) ?? DEFAULT_BASE_URL;

  const providerName = options.name ?? 'google.generative-ai';

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          'x-goog-api-key': loadApiKey({
            apiKey,
            environmentVariableName: 'GOOGLE_GENERATIVE_AI_API_KEY',
            description: 'Google Generative AI',
          }),
          ...options.headers,
        },
        `ai-sdk-google/${VERSION}`,
      ),
    );

  const getSupportedUrls = (
    modelId?: GoogleModelId,
    includeExternalUrls = modelId == null ||
      getGoogleLanguageModelEntry(modelId).capabilities.language.inputs
        .externalFileUrls,
  ) => ({
    '*': [
      googleFilesUrlPattern,
      new RegExp(`^${baseURL}/files/.*$`),
      new RegExp(
        `^https://(?:www\\.)?youtube\\.com/watch\\?v=[\\w-]+(?:&[\\w=&.-]*)?$`,
      ),
      new RegExp(`^https://youtu\\.be/[\\w-]+(?:\\?[\\w=&.-]*)?$`),
    ],
    ...(includeExternalUrls
      ? Object.fromEntries(
          supportedExternalUrlMediaTypes.map(mediaType => [
            mediaType,
            [externalHttpsUrlPattern],
          ]),
        )
      : {}),
  });

  const languageModelConfig = {
    provider: providerName,
    baseURL,
    headers: getHeaders,
    generateId: options.generateId ?? generateId,
    fetch: options.fetch,
  };

  const createChatModel = (modelId: GoogleModelId) =>
    new GoogleLanguageModel(modelId, {
      ...languageModelConfig,
      supportedUrls: () => getSupportedUrls(modelId),
    });

  const createBatch = () =>
    new GoogleBatch({
      provider: `${providerName.replace(/\.generative-ai$/, '')}.batch`,
      maxLineBytes: options.batchResultDownloads?.maxLineBytes,
      config: languageModelConfig,
      // Batch prompt conversion happens before the model is available to the
      // provider. Only advertise URL support shared by every batch model.
      supportedUrls: getSupportedUrls(undefined, false),
    });

  const createEmbeddingModel = (modelId: GoogleEmbeddingModelId) =>
    new GoogleEmbeddingModel(modelId, {
      provider: providerName,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createImageModel = (
    modelId: GoogleImageModelId,
    settings: GoogleImageSettings = {},
  ) =>
    new GoogleImageModel(modelId, settings, {
      provider: providerName,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createFiles = () =>
    new GoogleFiles({
      provider: providerName,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createVideoModel = (modelId: GoogleVideoModelId) =>
    new GoogleVideoModel(modelId, {
      provider: providerName,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      generateId: options.generateId ?? generateId,
    });

  const createRealtimeModel = (modelId: string) =>
    new GoogleRealtimeModel(modelId, {
      provider: `${providerName}.realtime`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createSpeechTranslationModel = (
    modelId: GoogleSpeechTranslationModelId,
  ) =>
    new GoogleSpeechTranslationModel(modelId, {
      provider: `${providerName}.speech-translation`,
      baseURL,
      headers: getHeaders,
      webSocket: options.webSocket,
    });

  const createSpeechModel = (modelId: GoogleSpeechModelId) =>
    new GoogleSpeechModel(modelId, {
      provider: `${providerName}.speech`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createTranscriptionModel = (modelId: GoogleTranscriptionModelId) =>
    new GoogleTranscriptionModel(modelId, {
      provider: `${providerName}.transcription`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const createInteractionsRealtimeModel = (
    modelId: string,
    conversation: GoogleRealtimeOptions['conversation'],
  ) =>
    new GoogleInteractionsRealtimeModel(modelId, {
      provider: `${providerName}.realtime`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      conversation,
    });

  const experimentalRealtimeFactory = Object.assign(
    (modelId: string, realtimeOptions?: GoogleRealtimeOptions) => {
      const api = realtimeOptions?.api ?? 'live';
      if (api !== 'live' && api !== 'interactions') {
        throw new InvalidArgumentError({
          argument: 'api',
          message: 'Google realtime api must be "live" or "interactions".',
        });
      }
      const conversation = realtimeOptions?.conversation;
      if (
        conversation !== undefined &&
        (api !== 'interactions' ||
          (conversation !== 'continuous' && conversation !== 'turn-based'))
      ) {
        throw new InvalidArgumentError({
          argument: 'conversation',
          message:
            'Google realtime conversation must be "continuous" or "turn-based" and requires api "interactions".',
        });
      }
      return api === 'interactions'
        ? createInteractionsRealtimeModel(modelId, conversation)
        : createRealtimeModel(modelId);
    },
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
  ) as GoogleRealtimeFactory;

  const createInteractionsModel = (
    modelIdOrAgent:
      | GoogleInteractionsModelId
      | { agent: GoogleInteractionsAgentName }
      | { managedAgent: string },
  ) =>
    new GoogleInteractionsLanguageModel(modelIdOrAgent, {
      provider: `${providerName}.interactions`,
      baseURL,
      headers: getHeaders,
      generateId: options.generateId ?? generateId,
      fetch: options.fetch,
    });

  const provider = function (modelId: GoogleModelId) {
    if (new.target) {
      throw new Error(
        'The Google Generative AI model function cannot be called with the new keyword.',
      );
    }

    return createChatModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createChatModel;
  provider.chat = createChatModel;
  provider.generativeAI = createChatModel;
  provider.decisionModel = (modelId: GoogleDecisionModelId) =>
    new DecisionGoogleModel(modelId, {
      provider: `${providerName.replace(/\.generative-ai$/, '')}.decision`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });
  provider.evaluationModel =
    provider.decisionModel as GoogleProvider['evaluationModel'];
  provider.extractionModel = (modelId: GoogleModelId) =>
    new ExtractionLanguageModel({
      model: createChatModel(modelId),
      provider: `${providerName.replace(/\.generative-ai$/, '')}.extraction`,
    });
  provider.experimental_batch = createBatch;
  provider.embedding = createEmbeddingModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbedding = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.image = createImageModel;
  provider.imageModel = createImageModel;
  provider.video = createVideoModel;
  provider.videoModel = createVideoModel;
  provider.experimental_realtime = experimentalRealtimeFactory;
  provider.files = createFiles;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;
  provider.speechTranslation = createSpeechTranslationModel;
  provider.translation = createSpeechTranslationModel;
  provider.speechTranslationModel = createSpeechTranslationModel;
  provider.interactions = createInteractionsModel;
  provider.tools = googleTools;

  return provider;
}

/**
 * Default Google Generative AI provider instance.
 */
export const google = createGoogle();
