import {
  NoSuchModelError,
  type Experimental_VideoModelV4 as VideoModelV4,
  type ExtensibleProviderOptions,
  type ImageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolve,
  type Resolvable,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { resolveKlingAIAuthToken } from './klingai-auth';
import { KlingAIImageModel } from './klingai-image-model';
import type { KlingAIImageModelOptions } from './klingai-image-model-options';
import type { KlingAIImageModelId } from './klingai-image-settings';
import { isKlingV4VideoModel } from './klingai-model-catalog';
import { KlingAIVideoModel } from './klingai-video-model';
import type { KlingAIVideoModelOptions } from './klingai-video-model-options';
import type { KlingAIVideoModelId } from './klingai-video-settings';
import { VERSION } from './version';

export interface KlingAIProviderSettings {
  /**
   * KlingAI API key. Default value is taken from the `KLINGAI_API_KEY`
   * environment variable.
   *
   * This is the recommended way to authenticate. When set, it takes precedence
   * over the legacy `accessKey` / `secretKey` pair.
   */
  apiKey?: Resolvable<string>;
  /**
   * KlingAI Access key. Default value is taken from the `KLINGAI_ACCESS_KEY`
   * environment variable.
   *
   * Legacy authentication. Used together with `secretKey` to sign a short-lived
   * JWT. Prefer `apiKey` instead.
   */
  accessKey?: string;
  /**
   * KlingAI Secret key. Default value is taken from the `KLINGAI_SECRET_KEY`
   * environment variable.
   *
   * Legacy authentication. Used together with `accessKey` to sign a short-lived
   * JWT. Prefer `apiKey` instead.
   */
  secretKey?: string;
  /**
   * Base URL for the API calls.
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

type KlingAITypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { klingai?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface KlingAIProvider extends ProviderV4 {
  /**
   * Creates a model for image generation.
   */
  image(
    modelId: KlingAIImageModelId,
  ): KlingAITypedModel<ImageModelV4, KlingAIImageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  imageModel(
    modelId: KlingAIImageModelId,
  ): KlingAITypedModel<ImageModelV4, KlingAIImageModelOptions>;

  /**
   * Creates a model for video generation.
   */
  video(
    modelId: KlingAIVideoModelId,
  ): KlingAITypedModel<VideoModelV4, KlingAIVideoModelOptions>;

  /**
   * Creates a model for video generation.
   */
  videoModel(
    modelId: KlingAIVideoModelId,
  ): KlingAITypedModel<VideoModelV4, KlingAIVideoModelOptions>;
}

const defaultBaseURL = 'https://api-singapore.klingai.com';

/**
 * Create a KlingAI provider instance.
 */
export function createKlingAI(
  options: KlingAIProviderSettings = {},
): KlingAIProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? defaultBaseURL) ?? defaultBaseURL;

  const createGetHeaders = (apiKeyOnly: boolean) => async () => {
    const token = await resolveKlingAIAuthToken({
      apiKey: await resolve(options.apiKey),
      accessKey: options.accessKey,
      secretKey: options.secretKey,
      ...(apiKeyOnly ? { apiKeyOnly: true } : {}),
    });

    return withUserAgentSuffix(
      {
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
      `ai-sdk-klingai/${VERSION}`,
    );
  };

  const getHeaders = createGetHeaders(false);
  const getV4Headers = createGetHeaders(true);

  const createImageModel = (modelId: KlingAIImageModelId): ImageModelV4 =>
    new KlingAIImageModel(modelId, {
      provider: 'klingai.image',
      baseURL,
      headers: getV4Headers,
      fetch: options.fetch,
    });

  const createVideoModel = (modelId: KlingAIVideoModelId): VideoModelV4 =>
    new KlingAIVideoModel(modelId, {
      provider: 'klingai.video',
      baseURL,
      headers: isKlingV4VideoModel(modelId) ? getV4Headers : getHeaders,
      fetch: options.fetch,
    });

  const noSuchModel = (
    modelId: string,
    modelType:
      | 'languageModel'
      | 'embeddingModel'
      | 'transcriptionModel'
      | 'speechModel'
      | 'rerankingModel',
  ): never => {
    throw new NoSuchModelError({ modelId, modelType });
  };

  const provider: KlingAIProvider = {
    specificationVersion: 'v4' as const,
    image: createImageModel,
    imageModel: createImageModel,
    video: createVideoModel,
    videoModel: createVideoModel,
    languageModel: (modelId: string) => noSuchModel(modelId, 'languageModel'),
    embeddingModel: (modelId: string) => noSuchModel(modelId, 'embeddingModel'),
  };

  return provider;
}

/**
 * Default KlingAI provider instance.
 */
export const klingai = createKlingAI();
