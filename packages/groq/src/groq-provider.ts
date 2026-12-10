import {
  NoSuchModelError,
  type ExtensibleProviderOptions,
  type LanguageModelV4,
  type ProviderV4,
  type TranscriptionModelV4,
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
import { GroqChatLanguageModel } from './groq-chat-language-model';
import type {
  GroqChatModelId,
  GroqLanguageModelChatOptions,
} from './groq-chat-language-model-options';
import type { GroqModelProviderOptions } from './groq-provider-options';
import type {
  GroqTranscriptionModelId,
  GroqTranscriptionModelOptions,
} from './groq-transcription-model-options';
import { GroqTranscriptionModel } from './groq-transcription-model';

import { groqTools } from './groq-tools';
import { VERSION } from './version';
type GroqTypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    { groq?: GroqModelProviderOptions<GroqLanguageModelChatOptions, MODEL_ID> }
  >;

export interface GroqProvider extends ProviderV4 {
  /**
   * Creates a model for text generation.
   */
  <MODEL_ID extends GroqChatModelId>(
    modelId: MODEL_ID,
  ): GroqTypedLanguageModel<MODEL_ID>;

  /**
   * Creates an Groq chat model for text generation.
   */
  languageModel<MODEL_ID extends GroqChatModelId>(
    modelId: MODEL_ID,
  ): GroqTypedLanguageModel<MODEL_ID>;

  /**
   * Creates a model for transcription.
   */
  transcription(
    modelId: GroqTranscriptionModelId,
  ): WithProviderOptions<
    TranscriptionModelV4,
    { groq?: ExtensibleProviderOptions<GroqTranscriptionModelOptions> }
  >;

  /**
   * Tools provided by Groq.
   */
  tools: typeof groqTools;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export interface GroqProviderSettings {
  /**
   * Base URL for the Groq API calls.
   */
  baseURL?: string;

  /**
   * API key for authenticating requests.
   * A function is called before each request and may return a promise.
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
 * Create an Groq provider instance.
 */
export function createGroq(options: GroqProviderSettings = {}): GroqProvider {
  const baseURL =
    withoutTrailingSlash(options.baseURL) ?? 'https://api.groq.com/openai/v1';

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'GROQ_API_KEY',
            description: 'Groq',
          })}`,
          ...options.headers,
        },
        `ai-sdk-groq/${VERSION}`,
      ),
    );

  const createChatModel = (modelId: GroqChatModelId) =>
    new GroqChatLanguageModel(modelId, {
      provider: 'groq.chat',
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const createLanguageModel = (modelId: GroqChatModelId) => {
    if (new.target) {
      throw new Error(
        'The Groq model function cannot be called with the new keyword.',
      );
    }

    return createChatModel(modelId);
  };

  const createTranscriptionModel = (modelId: GroqTranscriptionModelId) => {
    return new GroqTranscriptionModel(modelId, {
      provider: 'groq.transcription',
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
    });
  };

  const provider = function (modelId: GroqChatModelId) {
    return createLanguageModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.chat = createChatModel;

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;

  provider.tools = groqTools;

  return provider;
}

/**
 * Default Groq provider instance.
 */
export const groq = createGroq();
