import type { ProviderErrorStructure } from '@ai-sdk/openai-compatible';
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
import { CerebrasChatLanguageModel } from './cerebras-chat-language-model';
import type { CerebrasLanguageModelChatOptions } from './cerebras-chat-language-model-options';
import type { CerebrasChatModelId } from './cerebras-chat-options';
import type { CerebrasModelProviderOptions } from './cerebras-provider-options';
import { z } from 'zod/v4';
import { VERSION } from './version';
import { cerebrasMetadataExtractor } from './cerebras-metadata-extractor';
import { getCerebrasLanguageModelEntry } from './cerebras-model-catalog';

// Add error schema and structure
const cerebrasErrorSchema = z.object({
  message: z.string(),
  type: z.string(),
  param: z.string(),
  code: z.string(),
});

export type CerebrasErrorData = z.infer<typeof cerebrasErrorSchema>;

const cerebrasErrorStructure: ProviderErrorStructure<CerebrasErrorData> = {
  errorSchema: cerebrasErrorSchema,
  errorToMessage: data => data.message,
};

/**
 * Cerebras expects assistant reasoning history in the `reasoning` field, while
 * the shared OpenAI-compatible converter serializes it as `reasoning_content`.
 */
function transformCerebrasRequestBody(
  args: Record<string, any>,
): Record<string, any> {
  const {
    max_tokens: maxTokens,
    parallelToolCalls,
    topLogprobs,
    logitBias,
    serviceTier,
    queueThreshold: _queueThreshold,
    reasoningFormat,
    promptCacheKey,
    ...restArgs
  } = args;

  return {
    ...restArgs,
    ...(maxTokens !== undefined && {
      max_completion_tokens: maxTokens,
    }),
    ...(parallelToolCalls !== undefined && {
      parallel_tool_calls: parallelToolCalls,
    }),
    ...(topLogprobs !== undefined && { top_logprobs: topLogprobs }),
    ...(logitBias !== undefined && { logit_bias: logitBias }),
    ...(serviceTier !== undefined && { service_tier: serviceTier }),
    ...(reasoningFormat !== undefined && {
      reasoning_format: reasoningFormat,
    }),
    ...(promptCacheKey !== undefined && {
      prompt_cache_key: promptCacheKey,
    }),
    messages: Array.isArray(args.messages)
      ? args.messages.map(message => {
          if (
            message == null ||
            typeof message !== 'object' ||
            message.role !== 'assistant' ||
            !('reasoning_content' in message)
          ) {
            return message;
          }

          const { reasoning_content, ...rest } = message;

          return {
            ...rest,
            ...(!('reasoning' in rest) && reasoning_content !== undefined
              ? { reasoning: reasoning_content }
              : {}),
          };
        })
      : args.messages,
  };
}

export interface CerebrasProviderSettings {
  /**
   * Cerebras API key.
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

type CerebrasTypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    {
      cerebras?: CerebrasModelProviderOptions<
        CerebrasLanguageModelChatOptions,
        MODEL_ID
      >;
    }
  >;

export interface CerebrasProvider extends ProviderV4 {
  /**
   * Creates a Cerebras model for text generation.
   */
  <MODEL_ID extends CerebrasChatModelId>(
    modelId: MODEL_ID,
  ): CerebrasTypedLanguageModel<MODEL_ID>;

  /**
   * Creates a Cerebras model for text generation.
   */
  languageModel<MODEL_ID extends CerebrasChatModelId>(
    modelId: MODEL_ID,
  ): CerebrasTypedLanguageModel<MODEL_ID>;

  /**
   * Creates a Cerebras chat model for text generation.
   */
  chat<MODEL_ID extends CerebrasChatModelId>(
    modelId: MODEL_ID,
  ): CerebrasTypedLanguageModel<MODEL_ID>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;
}

export function createCerebras(
  options: CerebrasProviderSettings = {},
): CerebrasProvider {
  const baseURL = withoutTrailingSlash(
    options.baseURL ?? 'https://api.cerebras.ai/v1',
  );
  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      withUserAgentSuffix(
        {
          Authorization: `Bearer ${loadApiKey({
            apiKey,
            environmentVariableName: 'CEREBRAS_API_KEY',
            description: 'Cerebras API key',
          })}`,
          ...options.headers,
        },
        `ai-sdk-cerebras/${VERSION}`,
      ),
    );

  const createLanguageModel = (modelId: CerebrasChatModelId) => {
    return new CerebrasChatLanguageModel(modelId, {
      provider: `cerebras.chat`,
      url: ({ path }) => `${baseURL}${path}`,
      headers: getHeaders,
      fetch: options.fetch,
      errorStructure: cerebrasErrorStructure,
      supportsStructuredOutputs:
        getCerebrasLanguageModelEntry(modelId).capabilities.language
          .structuredOutput.jsonSchema,
      transformRequestBody: transformCerebrasRequestBody,
      metadataExtractor: cerebrasMetadataExtractor,
    });
  };

  const provider = (modelId: CerebrasChatModelId) =>
    createLanguageModel(modelId);

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.chat = createLanguageModel;

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  return provider;
}

export const cerebras = createCerebras();
