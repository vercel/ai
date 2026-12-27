import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type ProviderV4,
  type Experimental_DecisionModelV4 as DecisionModelV4,
  type Experimental_VideoModelV4 as VideoModelV4,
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
import { DecisionHeyGenModel } from './heygen-decision-model';
import type {
  HeyGenDecisionModelId,
  HeyGenDecisionModelOptions,
} from './heygen-decision-model-options';
import { HeyGenVideoModel } from './heygen-video-model';
import type { HeyGenVideoModelOptions } from './heygen-video-model-options';
import type { HeyGenVideoModelId } from './heygen-video-settings';
import { VERSION } from './version';

export interface HeyGenProviderSettings {
  /** API key. Defaults to the HEYGEN_API_KEY environment variable. */
  apiKey?: Resolvable<string>;
  /** API URL prefix. Defaults to https://api.heygen.com. */
  baseURL?: string;
  /** Additional headers to include in requests. */
  headers?: Record<string, string>;
  /** Custom fetch implementation. */
  fetch?: FetchFunction;
}

type HeyGenTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { heygen?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface HeyGenProvider extends ProviderV4 {
  video(
    modelId: HeyGenVideoModelId,
  ): HeyGenTypedModel<VideoModelV4, HeyGenVideoModelOptions>;
  videoModel(
    modelId: HeyGenVideoModelId,
  ): HeyGenTypedModel<VideoModelV4, HeyGenVideoModelOptions>;
  /** Creates an experimental decision model using the HeyGen Decision API. */
  decisionModel(
    modelId: HeyGenDecisionModelId,
  ): HeyGenTypedModel<DecisionModelV4, HeyGenDecisionModelOptions>;
}

export function createHeyGen(
  options: HeyGenProviderSettings = {},
): HeyGenProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? 'https://api.heygen.com') ??
    'https://api.heygen.com';
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          'x-api-key': loadApiKey({
            apiKey,
            environmentVariableName: 'HEYGEN_API_KEY',
            description: 'HeyGen',
          }),
          ...options.headers,
        },
        `ai-sdk-heygen/${VERSION}`,
      ),
    );
  const createVideoModel = (modelId: HeyGenVideoModelId): VideoModelV4 =>
    new HeyGenVideoModel(modelId, {
      provider: 'heygen.video',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  return {
    specificationVersion: 'v4',
    video: createVideoModel,
    videoModel: createVideoModel,
    decisionModel: (modelId: HeyGenDecisionModelId) =>
      new DecisionHeyGenModel(modelId, {
        provider: 'heygen.decision',
        baseURL,
        headers: getHeaders,
        fetch: options.fetch,
      }),
    languageModel(modelId) {
      throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
    },
    imageModel(modelId) {
      throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
    },
    embeddingModel(modelId) {
      throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
    },
  };
}

export const heygen = createHeyGen();
