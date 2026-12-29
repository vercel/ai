import {
  NoSuchModelError,
  type EmbeddingModelV4,
  type LanguageModelV4,
  type RerankingModelV4,
  type ProviderV4,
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
} from '@ai-sdk/provider-utils';
import { CohereChatLanguageModel } from './cohere-chat-language-model';
import type {
  CohereChatModelId,
  CohereLanguageModelChatOptions,
} from './cohere-chat-language-model-options';
import { CohereEmbeddingModel } from './cohere-embedding-model';
import type {
  CohereRerankingModelId,
  CohereRerankingModelOptions,
} from './reranking/cohere-reranking-model-options';
import { CohereRerankingModel } from './reranking/cohere-reranking-model';
import type {
  CohereEmbeddingModelId,
  CohereEmbeddingModelOptions,
} from './cohere-embedding-model-options';
import type {
  CohereEmbeddingModelProviderOptions,
  CohereModelProviderOptions,
  CohereRerankingModelProviderOptions,
  CohereTranscriptionModelProviderOptions,
} from './cohere-provider-options';
import { CohereTranscriptionModel } from './transcription/cohere-transcription-model';
import type {
  CohereTranscriptionModelId,
  CohereTranscriptionModelOptions,
} from './transcription/cohere-transcription-model-options';
import { VERSION } from './version';

type CohereTypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    {
      cohere?: CohereModelProviderOptions<
        CohereLanguageModelChatOptions,
        MODEL_ID
      >;
    }
  >;

type CohereTypedEmbeddingModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    EmbeddingModelV4,
    {
      cohere?: CohereEmbeddingModelProviderOptions<
        CohereEmbeddingModelOptions,
        MODEL_ID
      >;
    }
  >;

type CohereTypedRerankingModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    RerankingModelV4,
    {
      cohere?: CohereRerankingModelProviderOptions<
        CohereRerankingModelOptions,
        MODEL_ID
      >;
    }
  >;

type CohereTypedTranscriptionModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    TranscriptionModelV4,
    {
      cohere?: CohereTranscriptionModelProviderOptions<
        CohereTranscriptionModelOptions,
        MODEL_ID
      >;
    }
  >;

export interface CohereProvider extends ProviderV4 {
  <MODEL_ID extends CohereChatModelId>(
    modelId: MODEL_ID,
  ): CohereTypedLanguageModel<MODEL_ID>;

  /**
   * Creates a model for text generation.
   */
  languageModel<MODEL_ID extends CohereChatModelId>(
    modelId: MODEL_ID,
  ): CohereTypedLanguageModel<MODEL_ID>;

  /**
   * Creates a model for text embeddings.
   */
  embedding<MODEL_ID extends CohereEmbeddingModelId>(
    modelId: MODEL_ID,
  ): CohereTypedEmbeddingModel<MODEL_ID>;

  /**
   * Creates a model for text embeddings.
   */
  embeddingModel<MODEL_ID extends CohereEmbeddingModelId>(
    modelId: MODEL_ID,
  ): CohereTypedEmbeddingModel<MODEL_ID>;

  /**
   * @deprecated Use `embedding` instead.
   */
  textEmbedding<MODEL_ID extends CohereEmbeddingModelId>(
    modelId: MODEL_ID,
  ): CohereTypedEmbeddingModel<MODEL_ID>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel<MODEL_ID extends CohereEmbeddingModelId>(
    modelId: MODEL_ID,
  ): CohereTypedEmbeddingModel<MODEL_ID>;

  /**
   * Creates a model for reranking.
   */
  reranking<MODEL_ID extends CohereRerankingModelId>(
    modelId: MODEL_ID,
  ): CohereTypedRerankingModel<MODEL_ID>;

  /**
   * Creates a model for reranking.
   */
  rerankingModel<MODEL_ID extends CohereRerankingModelId>(
    modelId: MODEL_ID,
  ): CohereTypedRerankingModel<MODEL_ID>;

  /**
   * Creates a model for transcription.
   */
  transcription<MODEL_ID extends CohereTranscriptionModelId>(
    modelId: MODEL_ID,
  ): CohereTypedTranscriptionModel<MODEL_ID>;

  /**
   * Creates a model for transcription.
   */
  transcriptionModel<MODEL_ID extends CohereTranscriptionModelId>(
    modelId: MODEL_ID,
  ): CohereTypedTranscriptionModel<MODEL_ID>;
}

export interface CohereProviderSettings {
  /**
   * Use a different URL prefix for API calls, e.g. to use proxy servers.
   * The default prefix is `https://api.cohere.com/v2`.
   */
  baseURL?: string;

  /**
   * API key that is being send using the `Authorization` header.
   * It defaults to the `COHERE_API_KEY` environment variable.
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
   * Optional function to generate a unique ID for each request.
   */
  generateId?: () => string;
}

/**
 * Create a Cohere AI provider instance.
 */
export function createCohere(
  options: CohereProviderSettings = {},
): CohereProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL) ?? 'https://api.cohere.com/v2';

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'COHERE_API_KEY',
            description: 'Cohere',
          })}`,
          ...options.headers,
        },
        `ai-sdk-cohere/${VERSION}`,
      ),
    );

  const createChatModel = (modelId: CohereChatModelId) =>
    new CohereChatLanguageModel(modelId, {
      provider: 'cohere.chat',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
      generateId: options.generateId ?? generateId,
    });

  const createEmbeddingModel = (modelId: CohereEmbeddingModelId) =>
    new CohereEmbeddingModel(modelId, {
      provider: 'cohere.textEmbedding',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createRerankingModel = (modelId: CohereRerankingModelId) =>
    new CohereRerankingModel(modelId, {
      provider: 'cohere.reranking',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createTranscriptionModel = (modelId: CohereTranscriptionModelId) =>
    new CohereTranscriptionModel(modelId, {
      provider: 'cohere.transcription',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = function (modelId: CohereChatModelId) {
    if (new.target) {
      throw new Error(
        'The Cohere model function cannot be called with the new keyword.',
      );
    }

    return createChatModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createChatModel;
  provider.embedding = createEmbeddingModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbedding = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.reranking = createRerankingModel;
  provider.rerankingModel = createRerankingModel;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  return provider;
}

/**
 * Default Cohere provider instance.
 */
export const cohere = createCohere();
