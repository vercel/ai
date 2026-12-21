import type {
  Experimental_BatchV4 as BatchV4,
  Experimental_DecisionModelV4 as DecisionModelV4,
  EmbeddingModelV4,
  ExtensibleProviderOptions,
  Experimental_ExtractionModelV4 as ExtractionModelV4,
  FilesV4,
  ImageModelV4,
  LanguageModelV4,
  ProviderV4,
  SpeechModelV4,
  SkillsV4,
  TranscriptionModelV4,
  Experimental_SpeechTranslationModelV4 as SpeechTranslationModelV4,
  WithProviderOptions,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolveWith,
  loadApiKey,
  loadOptionalSetting,
  validateBaseURL,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import { Experimental_ExtractionLanguageModel as ExtractionLanguageModel } from '@ai-sdk/provider-utils/experimental-extraction';
import {
  DecisionOpenAIModel,
  type OpenAIDecisionModelId,
} from './openai-decision-model';
import type { OpenAIDecisionModelOptions } from './openai-decision-model-options';
import { OpenAIChatLanguageModel } from './chat/openai-chat-language-model';
import type {
  OpenAIChatModelId,
  OpenAILanguageModelChatOptions,
} from './chat/openai-chat-language-model-options';
import { OpenAICompletionLanguageModel } from './completion/openai-completion-language-model';
import type {
  OpenAICompletionModelId,
  OpenAILanguageModelCompletionOptions,
} from './completion/openai-completion-language-model-options';
import { OpenAIEmbeddingModel } from './embedding/openai-embedding-model';
import { OpenAIFiles } from './files/openai-files';
import type {
  OpenAIEmbeddingModelId,
  OpenAIEmbeddingModelOptions,
} from './embedding/openai-embedding-model-options';
import { OpenAIImageModel } from './image/openai-image-model';
import type { OpenAIImageModelId } from './image/openai-image-model-options';
import { openaiTools } from './openai-tools';
import { OpenAIBatch } from './openai-batch';
import { OpenAIResponsesLanguageModel } from './responses/openai-responses-language-model';
import {
  createOpenAIRealtimeFactory,
  type OpenAIRealtimeFactory,
} from './realtime/openai-realtime-factory';
import type {
  OpenAILanguageModelResponsesOptions,
  OpenAIResponsesModelId,
} from './responses/openai-responses-language-model-options';
import { OpenAISpeechModel } from './speech/openai-speech-model';
import type {
  OpenAISpeechModelId,
  OpenAISpeechModelOptions,
} from './speech/openai-speech-model-options';
import { OpenAITranscriptionModel } from './transcription/openai-transcription-model';
import type {
  OpenAITranscriptionModelId,
  OpenAITranscriptionModelOptions,
} from './transcription/openai-transcription-model-options';
import { OpenAISpeechTranslationModel } from './speech-translation/openai-speech-translation-model';
import type {
  OpenAISpeechTranslationModelId,
  OpenAISpeechTranslationModelOptions,
} from './speech-translation/openai-speech-translation-model-options';
import { OpenAISkills } from './skills/openai-skills';
import type {
  OpenAIEmbeddingModelProviderOptions,
  OpenAIImageModelProviderOptions,
  OpenAIModelProviderOptions,
} from './openai-provider-options';
import { VERSION } from './version';

type OpenAILanguageModel<
  OPTIONS,
  MODEL_ID extends string = string,
> = WithProviderOptions<
  LanguageModelV4,
  { openai?: OpenAIModelProviderOptions<OPTIONS, MODEL_ID> }
>;

type OpenAIModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { openai?: ExtensibleProviderOptions<OPTIONS> }
>;

type OpenAIEmbeddingModelTyped<MODEL_ID extends string = string> =
  WithProviderOptions<
    EmbeddingModelV4,
    {
      openai?: OpenAIEmbeddingModelProviderOptions<
        OpenAIEmbeddingModelOptions,
        MODEL_ID
      >;
    }
  >;

type OpenAIImageModelTyped<MODEL_ID extends string = string> =
  WithProviderOptions<
    ImageModelV4,
    { openai?: OpenAIImageModelProviderOptions<MODEL_ID> }
  >;

export interface OpenAIProvider extends ProviderV4 {
  <MODEL_ID extends OpenAIResponsesModelId>(
    modelId: MODEL_ID,
  ): OpenAILanguageModel<OpenAILanguageModelResponsesOptions, MODEL_ID>;

  /** Creates an experimental Choice/Score/Boolean decision model using the Decisions API. */
  decisionModel(
    modelId: OpenAIDecisionModelId,
  ): OpenAIModel<DecisionModelV4, OpenAIDecisionModelOptions>;
  /** @deprecated Use `decisionModel` instead. */
  evaluationModel(
    modelId: OpenAIDecisionModelId,
  ): OpenAIModel<
    DecisionModelV4 & { doEvaluate: DecisionModelV4['doDecide'] },
    OpenAIDecisionModelOptions
  >;

  /** Creates an experimental typed field extraction model using Responses. */
  extractionModel<MODEL_ID extends OpenAIResponsesModelId>(
    modelId: MODEL_ID,
  ): WithProviderOptions<
    ExtractionModelV4,
    {
      openai?: OpenAIModelProviderOptions<
        OpenAILanguageModelResponsesOptions,
        MODEL_ID
      >;
    }
  >;

  /**
   * Creates an OpenAI model for text generation.
   */
  languageModel<MODEL_ID extends OpenAIResponsesModelId>(
    modelId: MODEL_ID,
  ): OpenAILanguageModel<OpenAILanguageModelResponsesOptions, MODEL_ID>;

  /**
   * Creates an OpenAI chat model for text generation.
   */
  chat<MODEL_ID extends OpenAIChatModelId>(
    modelId: MODEL_ID,
  ): OpenAILanguageModel<OpenAILanguageModelChatOptions, MODEL_ID>;

  /**
   * Creates an OpenAI responses API model for text generation.
   */
  responses<MODEL_ID extends OpenAIResponsesModelId>(
    modelId: MODEL_ID,
  ): OpenAILanguageModel<OpenAILanguageModelResponsesOptions, MODEL_ID>;

  /**
   * Creates an OpenAI completion model for text generation.
   */
  completion(
    modelId: OpenAICompletionModelId,
  ): OpenAILanguageModel<OpenAILanguageModelCompletionOptions>;

  /**
   * Creates a model for text embeddings.
   */
  embedding<MODEL_ID extends OpenAIEmbeddingModelId>(
    modelId: MODEL_ID,
  ): OpenAIEmbeddingModelTyped<MODEL_ID>;

  /**
   * Creates a model for text embeddings.
   */
  embeddingModel<MODEL_ID extends OpenAIEmbeddingModelId>(
    modelId: MODEL_ID,
  ): OpenAIEmbeddingModelTyped<MODEL_ID>;

  /**
   * @deprecated Use `embedding` instead.
   */
  textEmbedding<MODEL_ID extends OpenAIEmbeddingModelId>(
    modelId: MODEL_ID,
  ): OpenAIEmbeddingModelTyped<MODEL_ID>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel<MODEL_ID extends OpenAIEmbeddingModelId>(
    modelId: MODEL_ID,
  ): OpenAIEmbeddingModelTyped<MODEL_ID>;

  /**
   * Creates a model for image generation.
   */
  image<MODEL_ID extends OpenAIImageModelId>(
    modelId: MODEL_ID,
  ): OpenAIImageModelTyped<MODEL_ID>;

  /**
   * Creates a model for image generation.
   */
  imageModel<MODEL_ID extends OpenAIImageModelId>(
    modelId: MODEL_ID,
  ): OpenAIImageModelTyped<MODEL_ID>;

  /**
   * Creates a model for transcription.
   */
  transcription(
    modelId: OpenAITranscriptionModelId,
  ): OpenAIModel<TranscriptionModelV4, OpenAITranscriptionModelOptions>;

  /**
   * Creates a model for streaming speech translation.
   */
  speechTranslation(
    modelId: OpenAISpeechTranslationModelId,
  ): OpenAIModel<SpeechTranslationModelV4, OpenAISpeechTranslationModelOptions>;

  /**
   * @deprecated Use `speechTranslation` instead.
   */
  translation(
    modelId: OpenAISpeechTranslationModelId,
  ): OpenAIModel<SpeechTranslationModelV4, OpenAISpeechTranslationModelOptions>;

  /**
   * Creates a model for streaming speech translation.
   */
  speechTranslationModel(
    modelId: OpenAISpeechTranslationModelId,
  ): OpenAIModel<SpeechTranslationModelV4, OpenAISpeechTranslationModelOptions>;

  /**
   * Creates a model for speech generation.
   */
  speech(
    modelId: OpenAISpeechModelId,
  ): OpenAIModel<SpeechModelV4, OpenAISpeechModelOptions>;

  /**
   * Creates an experimental realtime model for bidirectional audio/text
   * communication over WebSocket.
   */
  experimental_realtime: OpenAIRealtimeFactory;

  /**
   * Returns a FilesV4 interface for uploading files to OpenAI.
   */
  files(): FilesV4;

  /**
   * Returns a SkillsV4 interface for uploading skills to OpenAI.
   */
  skills(): SkillsV4;

  /**
   * Returns a BatchV4 interface for processing batches with OpenAI.
   */
  experimental_batch(): BatchV4<{ text: OpenAIResponsesModelId }>;

  /**
   * OpenAI-specific tools.
   */
  tools: typeof openaiTools;
}

export interface OpenAIProviderSettings {
  /** Settings for downloading JSON Lines batch results. */
  batchResultDownloads?: {
    /** Maximum UTF-8 bytes per row, excluding LF. Defaults to 64 MiB. */
    maxLineBytes?: number;
  };

  /**
   * Base URL for the OpenAI API calls.
   */
  baseURL?: string;

  /**
   * API key for authenticating requests.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;

  /**
   * OpenAI Organization.
   */
  organization?: string;

  /**
   * OpenAI project.
   */
  project?: string;

  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string>;

  /**
   * Provider name. Overrides the `openai` default name for 3rd party providers.
   */
  name?: string;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  /**
   * Custom WebSocket implementation. This is useful for testing or for
   * runtimes that need a WebSocket constructor with header support.
   */
  webSocket?: WebSocketConstructor;
}

/**
 * Create an OpenAI provider instance.
 */
export function createOpenAI(
  options: OpenAIProviderSettings = {},
): OpenAIProvider {
  const baseURL =
    withoutTrailingSlash(
      validateBaseURL(
        loadOptionalSetting({
          settingValue: options.baseURL,
          environmentVariableName: 'OPENAI_BASE_URL',
        }),
      ),
    ) ?? 'https://api.openai.com/v1';

  const providerName = options.name ?? 'openai';

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'OPENAI_API_KEY',
            description: 'OpenAI',
          })}`,
          'OpenAI-Organization': options.organization,
          'OpenAI-Project': options.project,
          ...options.headers,
        },
        `ai-sdk-openai/${VERSION}`,
      ),
    );

  const createChatModel = (modelId: OpenAIChatModelId) =>
    new OpenAIChatLanguageModel(modelId, {
      provider: `${providerName}.chat`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createCompletionModel = (modelId: OpenAICompletionModelId) =>
    new OpenAICompletionLanguageModel(modelId, {
      provider: `${providerName}.completion`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createEmbeddingModel = (modelId: OpenAIEmbeddingModelId) =>
    new OpenAIEmbeddingModel(modelId, {
      provider: `${providerName}.embedding`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createImageModel = (modelId: OpenAIImageModelId) =>
    new OpenAIImageModel(modelId, {
      provider: `${providerName}.image`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createTranscriptionModel = (modelId: OpenAITranscriptionModelId) =>
    new OpenAITranscriptionModel(modelId, {
      provider: `${providerName}.transcription`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const createSpeechTranslationModel = (
    modelId: OpenAISpeechTranslationModelId,
  ) =>
    new OpenAISpeechTranslationModel(modelId, {
      provider: `${providerName}.speech-translation`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      webSocket: options.webSocket,
    });

  const createSpeechModel = (modelId: OpenAISpeechModelId) =>
    new OpenAISpeechModel(modelId, {
      provider: `${providerName}.speech`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createFiles = () =>
    new OpenAIFiles({
      provider: `${providerName}.files`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createSkills = () =>
    new OpenAISkills({
      provider: `${providerName}.skills`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createLanguageModel = (modelId: OpenAIResponsesModelId) => {
    if (new.target) {
      throw new Error(
        'The OpenAI model function cannot be called with the new keyword.',
      );
    }

    return createResponsesModel(modelId);
  };

  const createResponsesModel = (modelId: OpenAIResponsesModelId) => {
    return new OpenAIResponsesLanguageModel(modelId, {
      provider: `${providerName}.responses`,
      baseURL,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      // Soft-deprecated. TODO: remove in v8
      fileIdPrefixes: ['file-'],
    });
  };

  const createBatch = () =>
    new OpenAIBatch({
      provider: `${providerName}.batch`,
      maxLineBytes: options.batchResultDownloads?.maxLineBytes,
      config: {
        provider: `${providerName}.responses`,
        baseURL,
        url: ({ path }) => `${baseURL}${path}`,
        headers: getHeaders,
        fetch: options.fetch,
        // Soft-deprecated. TODO: remove in v8
        fileIdPrefixes: ['file-'],
      },
    });

  const provider = function (modelId: OpenAIResponsesModelId) {
    return createLanguageModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.chat = createChatModel;
  provider.completion = createCompletionModel;
  provider.responses = createResponsesModel;
  provider.decisionModel = (modelId: OpenAIDecisionModelId) =>
    new DecisionOpenAIModel(modelId, {
      baseURL,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      provider: `${providerName}.decision`,
    });
  provider.evaluationModel =
    provider.decisionModel as OpenAIProvider['evaluationModel'];
  provider.extractionModel = (modelId: OpenAIResponsesModelId) =>
    new ExtractionLanguageModel({
      model: createLanguageModel(modelId),
      provider: `${providerName}.extraction`,
    });
  provider.embedding = createEmbeddingModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbedding = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;

  provider.image = createImageModel;
  provider.imageModel = createImageModel;

  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;

  provider.speechTranslation = createSpeechTranslationModel;
  provider.translation = createSpeechTranslationModel;
  provider.speechTranslationModel = createSpeechTranslationModel;

  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;
  provider.files = createFiles;
  provider.skills = createSkills;
  provider.experimental_batch = createBatch;

  provider.experimental_realtime = createOpenAIRealtimeFactory({
    provider: providerName,
    baseURL,
    headers: getHeaders,
    fetch: options.fetch,
  });

  provider.tools = openaiTools;

  return provider;
}

/**
 * Default OpenAI provider instance.
 */
export const openai = createOpenAI();
