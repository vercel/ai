import { getMoonshotAILanguageModelEntry } from './moonshotai-model-catalog';
import {
  NoSuchModelError,
  type LanguageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolveWith,
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { MoonshotAIChatLanguageModel } from './moonshotai-chat-language-model';
import type {
  MoonshotAIChatModelId,
  MoonshotAILanguageModelOptions,
} from './moonshotai-chat-options';
import type { MoonshotAIModelProviderOptions } from './moonshotai-provider-options';
import { VERSION } from './version';

export type { MoonshotAIErrorData } from './moonshotai-chat-api-types';

export interface MoonshotAIProviderSettings {
  /**
   * Moonshot API key. Default value is taken from the `MOONSHOT_API_KEY`
   * environment variable.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;
  /**
   * Base URL for the API calls.
   */
  baseURL?: string;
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

type MoonshotAITypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    {
      moonshotai?: MoonshotAIModelProviderOptions<
        MoonshotAILanguageModelOptions,
        MODEL_ID
      >;
    }
  >;

export interface MoonshotAIProvider extends ProviderV4 {
  /**
   * Creates a model for text generation.
   */
  <MODEL_ID extends MoonshotAIChatModelId>(
    modelId: MODEL_ID,
  ): MoonshotAITypedLanguageModel<MODEL_ID>;

  /**
   * Creates a chat model for text generation.
   */
  chatModel<MODEL_ID extends MoonshotAIChatModelId>(
    modelId: MODEL_ID,
  ): MoonshotAITypedLanguageModel<MODEL_ID>;

  /**
   * Creates a language model for text generation.
   */
  languageModel<MODEL_ID extends MoonshotAIChatModelId>(
    modelId: MODEL_ID,
  ): MoonshotAITypedLanguageModel<MODEL_ID>;
}

const defaultBaseURL = 'https://api.moonshot.ai/v1';

export function getModelStructuredOutputSupport(
  modelId: MoonshotAIChatModelId,
): boolean {
  // All known Moonshot models support structured output. Future IDs inherit
  // that support instead of depending on a specific family name.
  return getMoonshotAILanguageModelEntry(modelId).requestConfig.language
    .supportsStructuredOutputs;
}

export function createMoonshotAI(
  options: MoonshotAIProviderSettings = {},
): MoonshotAIProvider {
  const baseURL = withoutTrailingSlash(options.baseURL ?? defaultBaseURL);
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'MOONSHOT_API_KEY',
            description: 'Moonshot API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-moonshotai/${VERSION}`,
      ),
    );

  const createChatModel = (modelId: MoonshotAIChatModelId) => {
    return new MoonshotAIChatLanguageModel(modelId, {
      provider: 'moonshotai.chat',
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      includeUsage: true,
      supportsStructuredOutputs: getModelStructuredOutputSupport(modelId),
    });
  };

  const provider = (modelId: MoonshotAIChatModelId) => createChatModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.chatModel = createChatModel;
  provider.languageModel = createChatModel;

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };

  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  return provider;
}

export const moonshotai = createMoonshotAI();
