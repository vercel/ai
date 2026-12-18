import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type TranscriptionModelV4,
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
import { RevaiTranscriptionModel } from './revai-transcription-model';
import type { RevaiTranscriptionModelOptions } from './revai-transcription-model-options';
import type { RevaiTranscriptionModelId } from './revai-transcription-options';
import type { RevaiModelIds } from './revai-model-catalog';
import { VERSION } from './version';

type RevaiTranscriptionInputOptions = Omit<
  Partial<RevaiTranscriptionModelOptions>,
  'summarization_config' | 'translation_config'
> & {
  summarization_config?: Partial<
    NonNullable<RevaiTranscriptionModelOptions['summarization_config']>
  > | null;
  translation_config?:
    | (Omit<
        NonNullable<RevaiTranscriptionModelOptions['translation_config']>,
        'model'
      > & {
        model?: NonNullable<
          RevaiTranscriptionModelOptions['translation_config']
        >['model'];
      })
    | null;
};

type RevaiTypedModel<MODEL> = WithProviderOptions<
  MODEL,
  { revai?: ExtensibleProviderOptions<RevaiTranscriptionInputOptions> }
>;

export interface RevaiProvider extends ProviderV4 {
  (
    modelId: RevaiModelIds['legacyTranscription'],
    settings?: {},
  ): {
    transcription: RevaiTypedModel<RevaiTranscriptionModel>;
  };

  /**
   * Creates a model for transcription.
   */
  transcription(
    modelId: RevaiTranscriptionModelId,
  ): RevaiTypedModel<TranscriptionModelV4>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export interface RevaiProviderSettings {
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
 * Create a Rev.ai provider instance.
 */
export function createRevai(
  options: RevaiProviderSettings = {},
): RevaiProvider {
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'REVAI_API_KEY',
            description: 'Rev.ai',
          })}`,
          ...options.headers,
        },
        `ai-sdk-revai/${VERSION}`,
      ),
    );

  const createTranscriptionModel = (modelId: RevaiTranscriptionModelId) =>
    new RevaiTranscriptionModel(modelId, {
      provider: `revai.transcription`,
      url: ({ path }) => `https://api.rev.ai${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = function (modelId: RevaiTranscriptionModelId) {
    return {
      transcription: createTranscriptionModel(modelId),
    };
  };

  provider.specificationVersion = 'v4' as const;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;

  provider.languageModel = () => {
    throw new NoSuchModelError({
      modelId: 'unknown',
      modelType: 'languageModel',
      message: 'Rev.ai does not provide language models',
    });
  };

  provider.embeddingModel = () => {
    throw new NoSuchModelError({
      modelId: 'unknown',
      modelType: 'embeddingModel',
      message: 'Rev.ai does not provide text embedding models',
    });
  };
  provider.textEmbeddingModel = provider.embeddingModel;

  provider.imageModel = () => {
    throw new NoSuchModelError({
      modelId: 'unknown',
      modelType: 'imageModel',
      message: 'Rev.ai does not provide image models',
    });
  };

  return provider;
}

/**
 * Default Rev.ai provider instance.
 */
export const revai = createRevai();
