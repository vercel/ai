import {
  NoSuchModelError,
  type EmbeddingModelV4,
  type ExtensibleProviderOptions,
  type RerankingModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { VoyageEmbeddingModel } from './voyage-embedding-model';
import type {
  VoyageEmbeddingModelId,
  VoyageEmbeddingModelOptions,
} from './voyage-embedding-model-options';
import type {
  VoyageRerankingModelId,
  VoyageRerankingModelOptions,
} from './reranking/voyage-reranking-model-options';
import { VoyageRerankingModel } from './reranking/voyage-reranking-model';
import { VERSION } from './version';

type VoyageTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { voyage?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface VoyageProvider extends ProviderV4 {
  embedding(
    modelId: VoyageEmbeddingModelId,
  ): VoyageTypedModel<EmbeddingModelV4, VoyageEmbeddingModelOptions>;
  embeddingModel(
    modelId: VoyageEmbeddingModelId,
  ): VoyageTypedModel<EmbeddingModelV4, VoyageEmbeddingModelOptions>;
  textEmbedding(
    modelId: VoyageEmbeddingModelId,
  ): VoyageTypedModel<EmbeddingModelV4, VoyageEmbeddingModelOptions>;
  textEmbeddingModel(
    modelId: VoyageEmbeddingModelId,
  ): VoyageTypedModel<EmbeddingModelV4, VoyageEmbeddingModelOptions>;
  reranking(
    modelId: VoyageRerankingModelId,
  ): VoyageTypedModel<RerankingModelV4, VoyageRerankingModelOptions>;
  rerankingModel(
    modelId: VoyageRerankingModelId,
  ): VoyageTypedModel<RerankingModelV4, VoyageRerankingModelOptions>;
}

export interface VoyageProviderSettings {
  baseURL?: string;
  apiKey?: Resolvable<string>;
  headers?: Record<string, string>;
  fetch?: FetchFunction;
}

export function createVoyage(
  options: VoyageProviderSettings = {},
): VoyageProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL) ?? 'https://api.voyageai.com/v1';

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'VOYAGE_API_KEY',
            description: 'Voyage',
          })}`,
          ...options.headers,
        },
        `ai-sdk-voyage/${VERSION}`,
      ),
    );

  const createEmbeddingModel = (modelId: VoyageEmbeddingModelId) =>
    new VoyageEmbeddingModel(modelId, {
      provider: 'voyage.embedding',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createRerankingModel = (modelId: VoyageRerankingModelId) =>
    new VoyageRerankingModel(modelId, {
      provider: 'voyage.reranking',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider: VoyageProvider = {
    specificationVersion: 'v4' as const,
    embedding: createEmbeddingModel,
    embeddingModel: createEmbeddingModel,
    textEmbedding: createEmbeddingModel,
    textEmbeddingModel: createEmbeddingModel,
    reranking: createRerankingModel,
    rerankingModel: createRerankingModel,

    languageModel: (modelId: string) => {
      throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
    },

    imageModel: (modelId: string) => {
      throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
    },
  };

  return provider;
}

export const voyage = createVoyage();
