import {
  NoSuchModelError,
  type Experimental_DecisionModelV4 as DecisionModelV4,
  type ExtensibleProviderOptions,
  type LanguageModelV4,
  type EmbeddingModelV4,
  type ProviderV4,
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
} from '@ai-sdk/provider-utils';
import { PerplexityEmbeddingModel } from './perplexity-embedding-model';
import { DecisionPerplexityModel } from './perplexity-decision-model';
import type {
  PerplexityDecisionModelId,
  PerplexityDecisionModelOptions,
} from './perplexity-decision-model-options';
import type {
  PerplexityEmbeddingModelId,
  PerplexityEmbeddingModelOptions,
} from './perplexity-embedding-model-options';
import { PerplexityLanguageModel } from './perplexity-language-model';
import type { PerplexityLanguageModelOptions } from './perplexity-language-model-options';
import type { PerplexityLanguageModelId } from './perplexity-options';
import { VERSION } from './version';

type PerplexityTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { perplexity?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface PerplexityProvider extends ProviderV4 {
  /** Creates an experimental decision model using the Perplexity Decisions API. */
  decisionModel(
    modelId: PerplexityDecisionModelId,
  ): PerplexityTypedModel<DecisionModelV4, PerplexityDecisionModelOptions>;

  /**
   * Creates a Perplexity Agent API model or preset for text generation.
   */
  (
    modelId: PerplexityLanguageModelId,
  ): PerplexityTypedModel<LanguageModelV4, PerplexityLanguageModelOptions>;

  /**
   * Creates a Perplexity Agent API model or preset for text generation.
   */
  languageModel(
    modelId: PerplexityLanguageModelId,
  ): PerplexityTypedModel<LanguageModelV4, PerplexityLanguageModelOptions>;

  /**
   * Creates a Perplexity model for text embeddings.
   */
  embedding(
    modelId: PerplexityEmbeddingModelId,
  ): PerplexityTypedModel<EmbeddingModelV4, PerplexityEmbeddingModelOptions>;

  /**
   * Creates a Perplexity model for text embeddings.
   */
  embeddingModel(
    modelId: PerplexityEmbeddingModelId,
  ): PerplexityTypedModel<EmbeddingModelV4, PerplexityEmbeddingModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(
    modelId: PerplexityEmbeddingModelId,
  ): PerplexityTypedModel<EmbeddingModelV4, PerplexityEmbeddingModelOptions>;
}

export interface PerplexityProviderSettings {
  /**
   * Base URL for Perplexity API calls.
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
}

export function createPerplexity(
  options: PerplexityProviderSettings = {},
): PerplexityProvider {
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'PERPLEXITY_API_KEY',
            description: 'Perplexity',
          })}`,
          'X-Pplx-Integration': 'vercel-ai-sdk',
          ...options.headers,
        },
        `ai-sdk-perplexity/${VERSION}`,
      ),
    );

  const baseURL = withoutTrailingSlash(
    options.baseURL ?? 'https://api.perplexity.ai',
  )!;

  const createLanguageModel = (modelId: PerplexityLanguageModelId) => {
    return new PerplexityLanguageModel(modelId, {
      baseURL,
      headers: getHeaders,
      generateId,
      fetch: options.fetch,
    });
  };

  const createEmbeddingModel = (modelId: PerplexityEmbeddingModelId) =>
    new PerplexityEmbeddingModel(modelId, {
      provider: 'perplexity.embedding',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = (modelId: PerplexityLanguageModelId) =>
    createLanguageModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.decisionModel = (modelId: PerplexityDecisionModelId) =>
    new DecisionPerplexityModel(modelId, {
      provider: 'perplexity.decision',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  provider.embedding = createEmbeddingModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  return provider;
}

export const perplexity = createPerplexity();
