import type { OpenAILanguageModelResponsesOptions } from '@ai-sdk/openai';
import {
  applyPatch,
  customTool,
  OpenAIResponsesLanguageModel,
  shell,
  toolSearch,
  type OpenAIModelProviderOptions,
} from '@ai-sdk/openai/internal';
import {
  InvalidArgumentError,
  NoSuchModelError,
  type LanguageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  isValidHostnamePart,
  loadOptionalSetting,
  loadSetting,
  resolve,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { VERSION } from '../version';
import type { GoogleVertexOpenAIModelId } from './google-vertex-openai-options';

type GoogleVertexOpenAITools = {
  applyPatch: typeof applyPatch;
  customTool: typeof customTool;
  shell: typeof shell;
  toolSearch: typeof toolSearch;
};

/**
 * OpenAI tools supported by Google Vertex.
 * Only client-side tools are supported; hosted OpenAI tools (such as web
 * search, file search, code interpreter, image generation, and remote MCP)
 * are not available on Google Cloud.
 */
export const googleVertexOpenAITools: GoogleVertexOpenAITools = {
  applyPatch,
  customTool,
  shell,
  toolSearch,
};

type GoogleVertexOpenAITypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    {
      openai?: OpenAIModelProviderOptions<
        OpenAILanguageModelResponsesOptions,
        MODEL_ID
      >;
    }
  >;

export interface GoogleVertexOpenAIProvider extends ProviderV4 {
  /**
   * Creates a model for text generation using the OpenAI Responses API.
   */
  <MODEL_ID extends GoogleVertexOpenAIModelId>(
    modelId: MODEL_ID,
  ): GoogleVertexOpenAITypedLanguageModel<MODEL_ID>;
  (modelId: GoogleVertexOpenAIModelId): GoogleVertexOpenAITypedLanguageModel;

  /**
   * Creates a model for text generation using the OpenAI Responses API.
   */
  languageModel<MODEL_ID extends GoogleVertexOpenAIModelId>(
    modelId: MODEL_ID,
  ): GoogleVertexOpenAITypedLanguageModel<MODEL_ID>;
  languageModel(
    modelId: GoogleVertexOpenAIModelId,
  ): GoogleVertexOpenAITypedLanguageModel;

  /**
   * Creates an OpenAI Responses API model for text generation.
   */
  responses<MODEL_ID extends GoogleVertexOpenAIModelId>(
    modelId: MODEL_ID,
  ): GoogleVertexOpenAITypedLanguageModel<MODEL_ID>;
  responses(
    modelId: GoogleVertexOpenAIModelId,
  ): GoogleVertexOpenAITypedLanguageModel;

  /**
   * OpenAI tools supported by Google Vertex.
   * Only client-side tools are supported; hosted OpenAI tools are not
   * available on Google Cloud.
   */
  tools: typeof googleVertexOpenAITools;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export interface GoogleVertexOpenAIProviderSettings {
  /**
   * Google Cloud project ID. Defaults to the value of the `GOOGLE_VERTEX_PROJECT` environment variable.
   */
  project?: string;

  /**
   * Google Cloud location/region. Defaults to the value of the `GOOGLE_VERTEX_LOCATION` environment variable,
   * or `'global'` if not set. OpenAI partner models are available on `'global'` and `'us'`.
   */
  location?: string;

  /**
   * Base URL for the API calls. If not provided, will be constructed from project and location.
   */
  baseURL?: string;

  /**
   * Headers to use for requests. Can be:
   * - A headers object
   * - A Promise that resolves to a headers object
   * - A function that returns a headers object
   * - A function that returns a Promise of a headers object
   */
  headers?: Resolvable<Record<string, string | undefined>>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;
}

/**
 * Create a Google Vertex AI OpenAI provider instance.
 * Uses the OpenAI Responses API (`publishers/openai/v1/responses`) for OpenAI partner models.
 *
 * @see https://docs.cloud.google.com/gemini/platform/models/partner-models/openai/responses
 */
export function createGoogleVertexOpenAI(
  options: GoogleVertexOpenAIProviderSettings = {},
): GoogleVertexOpenAIProvider {
  const getBaseURL = () => {
    const baseURL = withoutTrailingSlash(options.baseURL);
    if (baseURL) {
      return baseURL;
    }

    const location =
      loadOptionalSetting({
        settingValue: options.location,
        environmentVariableName: 'GOOGLE_VERTEX_LOCATION',
      }) ?? 'global';
    if (!isValidHostnamePart(location)) {
      throw new InvalidArgumentError({
        argument: 'location',
        message:
          'Invalid Google Vertex location. Expected a single DNS label (letters, digits, and hyphens). Use `baseURL` for custom endpoints.',
      });
    }

    const project = loadSetting({
      settingValue: options.project,
      settingName: 'project',
      environmentVariableName: 'GOOGLE_VERTEX_PROJECT',
      description: 'Google Vertex project',
    });

    const getHost = () => {
      if (location === 'global') {
        return 'aiplatform.googleapis.com';
      } else if (location === 'eu' || location === 'us') {
        return `aiplatform.${location}.rep.googleapis.com`;
      } else {
        return `${location}-aiplatform.googleapis.com`;
      }
    };

    return `https://${getHost()}/v1/projects/${project}/locations/${location}/publishers/openai/v1`;
  };

  const getHeaders = async () =>
    withUserAgentSuffix(
      await resolve(options.headers ?? {}),
      `ai-sdk-google-vertex/${VERSION}`,
    );

  const createResponsesModel = (modelId: GoogleVertexOpenAIModelId) => {
    const baseURL = getBaseURL();

    return new OpenAIResponsesLanguageModel(modelId, {
      provider: 'googleVertex.openai.responses',
      baseURL,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  const provider = function (modelId: GoogleVertexOpenAIModelId) {
    if (new.target) {
      throw new Error(
        'The Google Vertex OpenAI model function cannot be called with the new keyword.',
      );
    }

    return createResponsesModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createResponsesModel;
  provider.responses = createResponsesModel;
  provider.embeddingModel = (modelId: string): never => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.imageModel = (modelId: string): never => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };
  provider.tools = googleVertexOpenAITools;

  return provider;
}
