import {
  NoSuchModelError,
  type Experimental_VideoModelV4,
  type ExtensibleProviderOptions,
  type ImageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  loadApiKey,
  withoutTrailingSlash,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { ByteDanceImageModel } from './bytedance-image-model';
import type { ByteDanceImageModelOptions } from './bytedance-image-model-options';
import type { ByteDanceImageModelId } from './bytedance-image-settings';
import { ByteDanceVideoModel } from './bytedance-video-model';
import type { ByteDanceVideoModelOptions } from './bytedance-video-model-options';
import type { ByteDanceVideoModelId } from './bytedance-video-settings';

export interface ByteDanceProviderSettings {
  /**
   * ByteDance Ark API key. Default value is taken from the `ARK_API_KEY`
   * environment variable.
   */
  apiKey?: Resolvable<string>;

  /**
   * Base URL for the API calls.
   * Default: https://ark.ap-southeast.bytepluses.com/api/v3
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

type ByteDanceTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { bytedance?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface ByteDanceProvider extends ProviderV4 {
  /**
   * Creates a model for video generation.
   */
  video(
    modelId: ByteDanceVideoModelId,
  ): ByteDanceTypedModel<Experimental_VideoModelV4, ByteDanceVideoModelOptions>;

  /**
   * Creates a model for video generation.
   */
  videoModel(
    modelId: ByteDanceVideoModelId,
  ): ByteDanceTypedModel<Experimental_VideoModelV4, ByteDanceVideoModelOptions>;

  /**
   * Creates a model for image generation.
   */
  image(
    modelId: ByteDanceImageModelId,
  ): ByteDanceTypedModel<ImageModelV4, ByteDanceImageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  imageModel(
    modelId: ByteDanceImageModelId,
  ): ByteDanceTypedModel<ImageModelV4, ByteDanceImageModelOptions>;
}

const defaultBaseURL = 'https://ark.ap-southeast.bytepluses.com/api/v3';

/**
 * Create a ByteDance provider instance.
 */
export function createByteDance(
  options: ByteDanceProviderSettings = {},
): ByteDanceProvider {
  const baseURL = withoutTrailingSlash(options.baseURL ?? defaultBaseURL);

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey => ({
      Authorization: `Bearer ${loadApiKey({
        apiKey,
        environmentVariableName: 'ARK_API_KEY',
        description: 'ByteDance ModelArk',
      })}`,
      'Content-Type': 'application/json',
      ...options.headers,
    }));

  const createVideoModel = (modelId: ByteDanceVideoModelId) =>
    new ByteDanceVideoModel(modelId, {
      provider: 'bytedance.video',
      baseURL: baseURL ?? defaultBaseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createImageModel = (modelId: ByteDanceImageModelId) =>
    new ByteDanceImageModel(modelId, {
      provider: 'bytedance.image',
      baseURL: baseURL ?? defaultBaseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  return {
    specificationVersion: 'v4' as const,
    embeddingModel: (modelId: string) => {
      throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
    },
    languageModel: (modelId: string) => {
      throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
    },
    image: createImageModel,
    imageModel: createImageModel,
    video: createVideoModel,
    videoModel: createVideoModel,
  };
}

/**
 * Default ByteDance provider instance.
 */
export const byteDance = createByteDance();
