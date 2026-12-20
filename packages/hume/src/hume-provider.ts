import { humeSpeechModelIds } from './hume-model-catalog';
import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type SpeechModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  resolveWith,
  type Resolvable,
  loadApiKey,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { HumeSpeechModel } from './hume-speech-model';
import type { HumeSpeechModelOptions } from './hume-speech-model-options';
import { VERSION } from './version';

type HumeTypedModel<MODEL> = WithProviderOptions<
  MODEL,
  { hume?: ExtensibleProviderOptions<HumeSpeechModelOptions> }
>;

export interface HumeProvider extends ProviderV4 {
  (settings?: {}): {
    speech: HumeTypedModel<HumeSpeechModel>;
  };

  /**
   * Creates a model for speech synthesis.
   */
  speech(): HumeTypedModel<SpeechModelV4>;
}

export interface HumeProviderSettings {
  /**
   * API key for authenticating requests. May be a string, promise, or a
   * synchronous/asynchronous callback called before each request.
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

/**
 * Create an Hume provider instance.
 */
export function createHume(options: HumeProviderSettings = {}): HumeProvider {
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          'X-Hume-Api-Key': loadApiKey({
            apiKey,
            environmentVariableName: 'HUME_API_KEY',
            description: 'Hume',
          }),
          ...options.headers,
        },
        `ai-sdk-hume/${VERSION}`,
      ),
    );

  const createSpeechModel = () =>
    new HumeSpeechModel(humeSpeechModelIds[0], {
      provider: `hume.speech`,
      url: ({ path }) => `https://api.hume.ai${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = function () {
    return {
      speech: createSpeechModel(),
    };
  };

  provider.specificationVersion = 'v4' as const;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;

  provider.languageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'languageModel',
      message: 'Hume does not provide language models',
    });
  };

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'embeddingModel',
      message: 'Hume does not provide embedding models',
    });
  };

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'imageModel',
      message: 'Hume does not provide image models',
    });
  };

  return provider;
}

/**
 * Default Hume provider instance.
 */
export const hume = createHume();
