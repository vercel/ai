import {
  NoSuchModelError,
  type LanguageModelV2,
  type ProviderV2,
} from '@ai-sdk/provider';
import {
  loadApiKey,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { SubquadraticChatLanguageModel } from './subquadratic-chat-language-model';
import type { SubquadraticChatModelId } from './subquadratic-chat-language-model-options';
import { VERSION } from './version';

export interface SubquadraticProviderSettings {
  /**
   * SubQ API key. Default value is taken from the `SUBQUADRATIC_API_KEY`
   * environment variable.
   */
  apiKey?: string;

  /**
   * Base URL for the API calls. Default: 'https://api.subq.ai/v1'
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

export interface SubquadraticProvider extends ProviderV2 {
  /**
   * Creates a chat model for text generation.
   */
  (modelId: SubquadraticChatModelId): LanguageModelV2;

  /**
   * Creates a chat model for text generation.
   */
  chatModel(modelId: SubquadraticChatModelId): LanguageModelV2;

  /**
   * Creates a language model for text generation. Alias for chatModel.
   */
  languageModel(modelId: SubquadraticChatModelId): LanguageModelV2;
}

const defaultBaseURL = 'https://api.subq.ai/v1';

export function createSubquadratic(
  options: SubquadraticProviderSettings = {},
): SubquadraticProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL ?? defaultBaseURL) ?? defaultBaseURL;
  const getHeaders = () =>
    withUserAgentSuffix(
      {
        Authorization: `Bearer ${loadApiKey({
          apiKey: options.apiKey,
          environmentVariableName: 'SUBQUADRATIC_API_KEY',
          description: 'SubQ API key',
        })}`,
        ...options.headers,
      },
      `ai-sdk-subquadratic/${VERSION}`,
    );

  const createChatModel = (modelId: SubquadraticChatModelId) =>
    new SubquadraticChatLanguageModel(modelId, {
      provider: 'subquadratic.chat',
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = (modelId: SubquadraticChatModelId) =>
    createChatModel(modelId);

  provider.specificationVersion = 'v2' as const;
  provider.chatModel = createChatModel;
  provider.languageModel = createChatModel;
  provider.textEmbeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'textEmbeddingModel' });
  };
  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };
  return provider;
}

export const subquadratic = createSubquadratic();
