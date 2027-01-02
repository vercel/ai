import {
  type Experimental_VideoModelV3 as VideoModelV3,
  type ImageModelV3,
  type ProviderV3,
  NoSuchModelError,
} from '@ai-sdk/provider';
import {
  type FetchFunction,
  withoutTrailingSlash,
  withUserAgentSuffix,
} from '@ai-sdk/provider-utils';
import { resolveKlingAIAuthToken } from './klingai-auth';
import { KlingAIImageModel } from './klingai-image-model';
import type { KlingAIImageModelId } from './klingai-image-settings';
import { isKlingV4VideoModel } from './klingai-v4-video';
import { KlingAIVideoModel } from './klingai-video-model';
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
  apiKey?: string;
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

export interface KlingAIProvider extends ProviderV3 {
  /**
   * Creates a model for image generation.
   */
  image(modelId: KlingAIImageModelId): ImageModelV3;

  /**
   * Creates a model for image generation.
   */
  imageModel(modelId: KlingAIImageModelId): ImageModelV3;

  /**
   * Creates a model for video generation.
   */
  video(modelId: KlingAIVideoModelId): VideoModelV3;

  /**
   * Creates a model for video generation.
   */
  videoModel(modelId: KlingAIVideoModelId): VideoModelV3;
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
      apiKey: options.apiKey,
      accessKey: options.accessKey,
      secretKey: options.secretKey,
      ...(apiKeyOnly ? { apiKeyOnly: true } : {}),
    });

    return withUserAgentSuffix(
      {
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
      `ai-sdk/klingai/${VERSION}`,
    );
  };

  const getHeaders = createGetHeaders(false);
  const getV4Headers = createGetHeaders(true);

  const createImageModel = (modelId: KlingAIImageModelId): ImageModelV3 =>
    new KlingAIImageModel(modelId, {
      provider: 'klingai.image',
      baseURL,
      headers: getV4Headers,
      fetch: options.fetch,
    });

  const createVideoModel = (modelId: KlingAIVideoModelId): VideoModelV3 =>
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
    specificationVersion: 'v3' as const,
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
