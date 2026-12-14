import { quiveraiRequestDefaults } from './quiverai-model-catalog';
import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type ImageModelV4,
  type LanguageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  createOpenResponses,
  type OpenResponsesProviderSettings,
} from '@ai-sdk/open-responses';
import {
  resolveWith,
  type Resolvable,
  loadApiKey,
  loadOptionalSetting,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import {
  getQuiverAIResponseErrorMetadata,
  quiveraiFailedResponseHandler,
} from './quiverai-error';
import { QuiverAILanguageModel } from './quiverai-language-model';
import type { QuiverAILanguageModelOptions } from './quiverai-language-model-options';
import { QuiverAIImageModel } from './quiverai-image-model';
import type { QuiverAIImageModelOptions } from './quiverai-image-model-options';
import type { QuiverAIImageModelId } from './quiverai-image-settings';
import type { QuiverAILanguageModelId } from './quiverai-language-model-settings';
import { VERSION } from './version';

export interface QuiverAIProviderSettings {
  /**
   * QuiverAI API key. Default value is taken from the `QUIVERAI_API_KEY`
   * environment variable.
   */
  apiKey?: Resolvable<string>;

  /**
   * Base URL for the API calls. Defaults to `https://api.quiver.ai/v1` and
   * falls back to the `QUIVERAI_BASE_URL` environment variable.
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

type QuiverAITypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  { quiverai?: ExtensibleProviderOptions<OPTIONS> }
>;

export interface QuiverAIProvider extends ProviderV4 {
  /**
   * Creates a language model for the QuiverAI Responses API.
   */
  (
    modelId: QuiverAILanguageModelId,
  ): QuiverAITypedModel<LanguageModelV4, QuiverAILanguageModelOptions>;

  /**
   * Creates a language model for the QuiverAI Responses API.
   */
  languageModel(
    modelId: QuiverAILanguageModelId,
  ): QuiverAITypedModel<LanguageModelV4, QuiverAILanguageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  image(
    modelId: QuiverAIImageModelId,
  ): QuiverAITypedModel<ImageModelV4, QuiverAIImageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  imageModel(
    modelId: QuiverAIImageModelId,
  ): QuiverAITypedModel<ImageModelV4, QuiverAIImageModelOptions>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;

  /**
   * QuiverAI caller-executed tools.
   */
  tools: ReturnType<typeof createOpenResponses>['tools'];
}

const defaultBaseURL = 'https://api.quiver.ai/v1';

export function createQuiverAI(
  options: QuiverAIProviderSettings = {},
): QuiverAIProvider {
  const baseURL =
    withoutTrailingSlash(
      loadOptionalSetting({
        settingValue: options.baseURL,
        environmentVariableName: 'QUIVERAI_BASE_URL',
      }),
    ) ?? defaultBaseURL;

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey => ({
      Authorization: `Bearer ${loadApiKey({
        apiKey,
        environmentVariableName: 'QUIVERAI_API_KEY',
        description: 'QuiverAI',
      })}`,
      ...options.headers,
    }));

  const getImageHeaders = () =>
    resolveWith(getHeaders, headers =>
      withUserAgentSuffix(headers, `ai-sdk-quiverai/${VERSION}`),
    );

  const responsesConfig: OpenResponsesProviderSettings = {
    name: 'quiverai',
    url: `${baseURL}/responses`,
    headers: getHeaders,
    fetch: options.fetch,
    failedResponseHandler: quiveraiFailedResponseHandler,
    getResponseErrorMetadata: getQuiverAIResponseErrorMetadata,
    strictResponseInput: true,
    customToolId: 'quiverai.custom',
    structuredOutputs: quiveraiRequestDefaults.language.structuredOutputs,
    userAgentSuffix: `ai-sdk-quiverai/${VERSION}`,
  };
  const responsesProvider = createOpenResponses(responsesConfig);

  const createLanguageModel = (modelId: QuiverAILanguageModelId) =>
    new QuiverAILanguageModel(
      responsesProvider.languageModel(modelId),
      responsesConfig,
    );

  const createImageModel = (modelId: QuiverAIImageModelId) =>
    new QuiverAIImageModel(modelId, {
      provider: 'quiverai.image',
      baseURL,
      headers: getImageHeaders,
      fetch: options.fetch,
    });

  const embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({
      modelId,
      modelType: 'embeddingModel',
    });
  };

  const provider = function (modelId: QuiverAILanguageModelId) {
    return createLanguageModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.image = createImageModel;
  provider.imageModel = createImageModel;
  provider.embeddingModel = embeddingModel;
  provider.textEmbeddingModel = embeddingModel;
  provider.tools = responsesProvider.tools;

  return provider;
}

export const quiverai = createQuiverAI();
