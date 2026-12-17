import {
  NoSuchModelError,
  type Experimental_VideoModelV3 as VideoModelV3,
  type ProviderV3,
} from '@ai-sdk/provider';
import {
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { MetaVideoModel } from './meta-video-model';
import type { MetaVideoModelId } from './meta-video-model-options';
import { VERSION } from './version';

export interface MetaProviderSettings {
  /**
   * Meta Model API key. Default value is taken from the `META_API_KEY`
   * environment variable.
   */
  apiKey?: string;

  /**
   * Base URL for the API calls. Default: 'https://api.meta.ai/v1'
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

export interface MetaProvider extends ProviderV3 {
  /**
   * Creates a Meta model for video generation.
   */
  video(modelId: MetaVideoModelId): VideoModelV3;

  /**
   * Creates a Meta model for video generation.
   */
  videoModel(modelId: MetaVideoModelId): VideoModelV3;
}

const defaultBaseURL = 'https://api.meta.ai/v1';

/**
 * Create a Meta provider instance.
 */
export function createMeta(options: MetaProviderSettings = {}): MetaProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? defaultBaseURL) ?? defaultBaseURL;

  const getHeaders = () =>
    withUserAgentSuffix(
      {
        Authorization: `Bearer ${loadApiKey({
          apiKey: options.apiKey,
          environmentVariableName: 'META_API_KEY',
          description: 'Meta Model API key',
        })}`,
        ...options.headers,
      },
      `ai-sdk-meta/${VERSION}`,
    );

  const createVideoModel = (modelId: MetaVideoModelId): VideoModelV3 =>
    new MetaVideoModel(modelId, {
      provider: 'meta.video',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  return {
    specificationVersion: 'v3',
    video: createVideoModel,
    videoModel: createVideoModel,
    languageModel(modelId: string) {
      throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
    },
    imageModel(modelId: string) {
      throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
    },
    embeddingModel(modelId: string) {
      throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
    },
  };
}

export const meta = createMeta();
