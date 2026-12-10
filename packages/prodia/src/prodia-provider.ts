import {
  NoSuchModelError,
  type Experimental_VideoModelV4,
  type ExtensibleProviderOptions,
  type ImageModelV4,
  type LanguageModelV4,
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
import { ProdiaImageModel } from './prodia-image-model';
import type { ProdiaImageModelOptions } from './prodia-image-model-options';
import type { ProdiaImageModelId } from './prodia-image-settings';
import { ProdiaLanguageModel } from './prodia-language-model';
import type { ProdiaLanguageModelOptions } from './prodia-language-model-options';
import type { ProdiaLanguageModelId } from './prodia-language-model-settings';
import { ProdiaVideoModel } from './prodia-video-model';
import type { ProdiaVideoModelOptions } from './prodia-video-model-options';
import type { ProdiaVideoModelId } from './prodia-video-model-settings';
import { VERSION } from './version';

export interface ProdiaProviderSettings {
  /**
   * Prodia API key. Default value is taken from the `PRODIA_TOKEN` environment variable.
   */
  apiKey?: Resolvable<string>;

  /**
   * Base URL for the API calls. Defaults to `https://inference.prodia.com/v2`.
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

type ProdiaTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { prodia?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface ProdiaProvider extends ProviderV4 {
  /**
   * Creates a language model for multimodal generation (img2img with text+image output).
   */
  languageModel(
    modelId: ProdiaLanguageModelId,
  ): ProdiaTypedModel<LanguageModelV4, ProdiaLanguageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  image(
    modelId: ProdiaImageModelId,
  ): ProdiaTypedModel<ImageModelV4, ProdiaImageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  imageModel(
    modelId: ProdiaImageModelId,
  ): ProdiaTypedModel<ImageModelV4, ProdiaImageModelOptions>;

  /**
   * Creates a model for video generation.
   */
  video(
    modelId: ProdiaVideoModelId,
  ): ProdiaTypedModel<Experimental_VideoModelV4, ProdiaVideoModelOptions>;

  /**
   * Creates a model for video generation.
   */
  videoModel(
    modelId: ProdiaVideoModelId,
  ): ProdiaTypedModel<Experimental_VideoModelV4, ProdiaVideoModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

const defaultBaseURL = 'https://inference.prodia.com/v2';

export function createProdia(
  options: ProdiaProviderSettings = {},
): ProdiaProvider {
  const baseURL = withoutTrailingSlash(options.baseURL ?? defaultBaseURL);
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'PRODIA_TOKEN',
            description: 'Prodia',
          })}`,
          ...options.headers,
        },
        `ai-sdk-prodia/${VERSION}`,
      ),
    );

  const createImageModel = (modelId: ProdiaImageModelId) =>
    new ProdiaImageModel(modelId, {
      provider: 'prodia.image',
      baseURL: baseURL ?? defaultBaseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createLanguageModel = (modelId: ProdiaLanguageModelId) =>
    new ProdiaLanguageModel(modelId, {
      provider: 'prodia.language',
      baseURL: baseURL ?? defaultBaseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createVideoModel = (modelId: ProdiaVideoModelId) =>
    new ProdiaVideoModel(modelId, {
      provider: 'prodia.video',
      baseURL: baseURL ?? defaultBaseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'embeddingModel',
    });
  };

  return {
    specificationVersion: 'v4',
    languageModel: createLanguageModel,
    imageModel: createImageModel,
    image: createImageModel,
    videoModel: createVideoModel,
    video: createVideoModel,
    embeddingModel,
    textEmbeddingModel: embeddingModel,
  };
}

export const prodia = createProdia();
