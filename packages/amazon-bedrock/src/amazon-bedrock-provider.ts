import {
  anthropicTools,
  type AnthropicLanguageModelOptions,
} from '@ai-sdk/anthropic/internal';
import type {
  EmbeddingModelV4,
  ExtensibleProviderOptions,
  ImageModelV4,
  LanguageModelV4,
  ProviderV4,
  RerankingModelV4,
  WithProviderOptions,
} from '@ai-sdk/provider';
import {
  generateId,
  loadOptionalSetting,
  loadSetting,
  withUserAgentSuffix,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { AmazonBedrockChatLanguageModel } from './amazon-bedrock-chat-language-model';
import type {
  AmazonBedrockChatModelId,
  AmazonBedrockChatModelSettings,
  AmazonBedrockLanguageModelChatOptions,
} from './amazon-bedrock-chat-language-model-options';
import { AmazonBedrockEmbeddingModel } from './amazon-bedrock-embedding-model';
import type {
  AmazonBedrockEmbeddingModelId,
  AmazonBedrockEmbeddingModelOptions,
  AmazonBedrockEmbeddingModelSettings,
} from './amazon-bedrock-embedding-model-options';
import { AmazonBedrockImageModel } from './amazon-bedrock-image-model';
import type { AmazonBedrockImageModelOptions } from './amazon-bedrock-image-model-options';
import type { AmazonBedrockImageModelId } from './amazon-bedrock-image-settings';
import type { AmazonBedrockEmbeddingModelProviderOptions } from './amazon-bedrock-provider-options';
import {
  createApiKeyFetchFunction,
  createSigV4FetchFunction,
  type AmazonBedrockCredentials,
} from './amazon-bedrock-sigv4-fetch';
import { AmazonBedrockRerankingModel } from './reranking/amazon-bedrock-reranking-model';
import type {
  AmazonBedrockRerankingModelId,
  AmazonBedrockRerankingModelOptions,
} from './reranking/amazon-bedrock-reranking-model-options';
import { resolveAmazonBedrockBaseURL } from './resolve-amazon-bedrock-base-url';
import { VERSION } from './version';

export interface AmazonBedrockProviderSettings {
  /**
   * The AWS region to use for the Bedrock provider. Defaults to the value of the
   * `AWS_REGION` environment variable.
   */
  region?: string;

  /**
   * API key for authenticating requests using Bearer token authentication.
   * A callback is resolved before each request and must return a non-empty key.
   * When provided, this will be used instead of AWS SigV4 authentication.
   * Defaults to the value of the `AWS_BEARER_TOKEN_BEDROCK` environment variable.
   *
   * @example
   * ```typescript
   * // Using API key directly
   * const bedrock = createAmazonBedrock({
   * apiKey: 'your-api-key-here',
   * region: 'us-east-1'
   * });
   *
   * // Using environment variable AWS_BEARER_TOKEN_BEDROCK
   * const bedrock = createAmazonBedrock({
   * region: 'us-east-1'
   * });
   * ```
   *
   * Note: When `apiKey` is provided, it takes precedence over AWS SigV4 authentication.
   * If neither `apiKey` nor `AWS_BEARER_TOKEN_BEDROCK` environment variable is set,
   * the provider will fall back to AWS SigV4 authentication using AWS credentials.
   */
  apiKey?: Resolvable<string>;

  /**
   * The AWS access key ID to use for the Bedrock provider. Defaults to the value of the
   * `AWS_ACCESS_KEY_ID` environment variable.
   */
  accessKeyId?: string;

  /**
   * The AWS secret access key to use for the Bedrock provider. Defaults to the value of the
   * `AWS_SECRET_ACCESS_KEY` environment variable.
   */
  secretAccessKey?: string;

  /**
   * The AWS session token to use for the Bedrock provider. When `accessKeyId` and
   * `secretAccessKey` are both passed explicitly as options, only this field is used
   * If either access key field is omitted and resolved from the environment, the
   * session token also falls back to `AWS_SESSION_TOKEN` when not set here.
   */
  sessionToken?: string;

  /**
   * Base URL for the Bedrock API calls.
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

  /**
   * The AWS credential provider to use for the Bedrock provider to get dynamic
   * credentials similar to the AWS SDK. Setting a provider here will cause its
   * credential values to be used instead of the `accessKeyId`, `secretAccessKey`,
   * and `sessionToken` settings.
   */
  credentialProvider?: () => PromiseLike<
    Omit<AmazonBedrockCredentials, 'region'>
  >;

  // for testing
  generateId?: () => string;
}

type BedrockTypedLanguageModel = WithProviderOptions<
  LanguageModelV4,
  {
    amazonBedrock?: ExtensibleProviderOptions<AmazonBedrockLanguageModelChatOptions>;
    bedrock?: ExtensibleProviderOptions<AmazonBedrockLanguageModelChatOptions>;
    anthropic?: ExtensibleProviderOptions<AnthropicLanguageModelOptions>;
  }
>;

type BedrockTypedEmbeddingModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    EmbeddingModelV4,
    {
      amazonBedrock?: AmazonBedrockEmbeddingModelProviderOptions<
        AmazonBedrockEmbeddingModelOptions,
        MODEL_ID
      >;
      bedrock?: AmazonBedrockEmbeddingModelProviderOptions<
        AmazonBedrockEmbeddingModelOptions,
        MODEL_ID
      >;
    }
  >;

type BedrockTypedModel<MODEL, OPTIONS> = WithProviderOptions<
  MODEL,
  {
    amazonBedrock?: ExtensibleProviderOptions<OPTIONS>;
    bedrock?: ExtensibleProviderOptions<OPTIONS>;
  }
>;

export interface AmazonBedrockProvider extends ProviderV4 {
  (
    modelId: AmazonBedrockChatModelId,
    settings?: AmazonBedrockChatModelSettings,
  ): BedrockTypedLanguageModel;

  languageModel(
    modelId: AmazonBedrockChatModelId,
    settings?: AmazonBedrockChatModelSettings,
  ): BedrockTypedLanguageModel;

  /**
   * Creates a model for text embeddings.
   */
  embedding<MODEL_ID extends AmazonBedrockEmbeddingModelId>(
    modelId: MODEL_ID,
    settings?: AmazonBedrockEmbeddingModelSettings,
  ): BedrockTypedEmbeddingModel<MODEL_ID>;

  /**
   * Creates a model for text embeddings.
   */
  embeddingModel<MODEL_ID extends AmazonBedrockEmbeddingModelId>(
    modelId: MODEL_ID,
    settings?: AmazonBedrockEmbeddingModelSettings,
  ): BedrockTypedEmbeddingModel<MODEL_ID>;

  /**
   * @deprecated Use `embedding` instead.
   */
  textEmbedding<MODEL_ID extends AmazonBedrockEmbeddingModelId>(
    modelId: MODEL_ID,
    settings?: AmazonBedrockEmbeddingModelSettings,
  ): BedrockTypedEmbeddingModel<MODEL_ID>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel<MODEL_ID extends AmazonBedrockEmbeddingModelId>(
    modelId: MODEL_ID,
    settings?: AmazonBedrockEmbeddingModelSettings,
  ): BedrockTypedEmbeddingModel<MODEL_ID>;

  /**
   * Creates a model for image generation.
   */
  image(
    modelId: AmazonBedrockImageModelId,
  ): BedrockTypedModel<ImageModelV4, AmazonBedrockImageModelOptions>;

  /**
   * Creates a model for image generation.
   */
  imageModel(
    modelId: AmazonBedrockImageModelId,
  ): BedrockTypedModel<ImageModelV4, AmazonBedrockImageModelOptions>;

  /**
   * Creates a model for reranking documents.
   */
  reranking(
    modelId: AmazonBedrockRerankingModelId,
  ): BedrockTypedModel<RerankingModelV4, AmazonBedrockRerankingModelOptions>;

  /**
   * Creates a model for reranking documents.
   */
  rerankingModel(
    modelId: AmazonBedrockRerankingModelId,
  ): BedrockTypedModel<RerankingModelV4, AmazonBedrockRerankingModelOptions>;

  /**
   * Anthropic-specific tools that can be used with Anthropic models on Bedrock.
   */
  tools: typeof anthropicTools;
}

/**
 * Create an Amazon Bedrock provider instance.
 */
export function createAmazonBedrock(
  options: AmazonBedrockProviderSettings = {},
): AmazonBedrockProvider {
  // Check for API key authentication first
  const rawApiKey =
    typeof options.apiKey === 'string' || options.apiKey == null
      ? loadOptionalSetting({
          settingValue: options.apiKey,
          environmentVariableName: 'AWS_BEARER_TOKEN_BEDROCK',
        })
      : options.apiKey;

  // FIX 1: Validate API key to ensure proper fallback to SigV4
  // Only use API key if it's a non-empty, non-whitespace string
  const apiKey =
    typeof rawApiKey === 'string' ? rawApiKey.trim() || undefined : rawApiKey;

  // Use API key authentication if available, otherwise fall back to SigV4
  const fetchFunction = apiKey
    ? createApiKeyFetchFunction(apiKey, options.fetch)
    : createSigV4FetchFunction(async () => {
        const region = loadSetting({
          settingValue: options.region,
          settingName: 'region',
          environmentVariableName: 'AWS_REGION',
          description: 'AWS region',
        });

        // If a credential provider is provided, use it to get the credentials.
        if (options.credentialProvider) {
          try {
            return {
              ...(await options.credentialProvider()),
              region,
            };
          } catch (error) {
            // Error handling for credential provider failures
            const errorMessage =
              error instanceof Error ? error.message : String(error);
            throw new Error(
              `AWS credential provider failed: ${errorMessage}. ` +
                'Please ensure your credential provider returns valid AWS credentials ' +
                'with accessKeyId and secretAccessKey properties.',
            );
          }
        }

        // Enhanced error handling for SigV4 credential loading
        try {
          return {
            region,
            accessKeyId: loadSetting({
              settingValue: options.accessKeyId,
              settingName: 'accessKeyId',
              environmentVariableName: 'AWS_ACCESS_KEY_ID',
              description: 'AWS access key ID',
            }),
            secretAccessKey: loadSetting({
              settingValue: options.secretAccessKey,
              settingName: 'secretAccessKey',
              environmentVariableName: 'AWS_SECRET_ACCESS_KEY',
              description: 'AWS secret access key',
            }),
            sessionToken:
              options.accessKeyId != null && options.secretAccessKey != null
                ? options.sessionToken
                : loadOptionalSetting({
                    settingValue: options.sessionToken,
                    environmentVariableName: 'AWS_SESSION_TOKEN',
                  }),
          };
        } catch (error) {
          // Provide helpful error message for missing AWS credentials
          const errorMessage =
            error instanceof Error ? error.message : String(error);
          if (
            errorMessage.includes('AWS_ACCESS_KEY_ID') ||
            errorMessage.includes('accessKeyId')
          ) {
            throw new Error(
              'AWS SigV4 authentication requires AWS credentials. Please provide either:\n' +
                '1. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY environment variables\n' +
                '2. Provide accessKeyId and secretAccessKey in options\n' +
                '3. Use a credentialProvider function\n' +
                '4. Use API key authentication with AWS_BEARER_TOKEN_BEDROCK or apiKey option\n' +
                `Original error: ${errorMessage}`,
            );
          }
          if (
            errorMessage.includes('AWS_SECRET_ACCESS_KEY') ||
            errorMessage.includes('secretAccessKey')
          ) {
            throw new Error(
              'AWS SigV4 authentication requires both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY. ' +
                'Please ensure both credentials are provided.\n' +
                `Original error: ${errorMessage}`,
            );
          }
          // Re-throw other errors as-is
          throw error;
        }
      }, options.fetch);

  const getHeaders = () => {
    const baseHeaders = options.headers ?? {};
    return withUserAgentSuffix(baseHeaders, `ai-sdk-amazon-bedrock/${VERSION}`);
  };

  const getAmazonBedrockRuntimeBaseUrl = (): string =>
    resolveAmazonBedrockBaseURL({
      baseURL: options.baseURL,
      getRegion: () =>
        loadSetting({
          settingValue: options.region,
          settingName: 'region',
          environmentVariableName: 'AWS_REGION',
          description: 'AWS region',
        }),
      service: 'bedrock-runtime',
      serviceEndpointUrlEnvironmentVariableName:
        'AWS_ENDPOINT_URL_BEDROCK_RUNTIME',
    });

  const getAmazonBedrockAgentRuntimeBaseUrl = (): string =>
    resolveAmazonBedrockBaseURL({
      baseURL: options.baseURL,
      getRegion: () =>
        loadSetting({
          settingValue: options.region,
          settingName: 'region',
          environmentVariableName: 'AWS_REGION',
          description: 'AWS region',
        }),
      service: 'bedrock-agent-runtime',
      serviceEndpointUrlEnvironmentVariableName:
        'AWS_ENDPOINT_URL_BEDROCK_AGENT_RUNTIME',
    });

  const createChatModel = (
    modelId: AmazonBedrockChatModelId,
    settings: AmazonBedrockChatModelSettings = {},
  ) =>
    new AmazonBedrockChatLanguageModel(modelId, {
      baseUrl: getAmazonBedrockRuntimeBaseUrl,
      headers: getHeaders,
      fetch: fetchFunction,
      generateId,
      modelFamily: settings.modelFamily,
      modelId: settings.modelId,
    });

  const provider = function (
    modelId: AmazonBedrockChatModelId,
    settings?: AmazonBedrockChatModelSettings,
  ) {
    if (new.target) {
      throw new Error(
        'The Amazon Bedrock model function cannot be called with the new keyword.',
      );
    }

    return createChatModel(modelId, settings);
  };

  const createEmbeddingModel = (
    modelId: AmazonBedrockEmbeddingModelId,
    settings: AmazonBedrockEmbeddingModelSettings = {},
  ) =>
    new AmazonBedrockEmbeddingModel(modelId, {
      baseUrl: getAmazonBedrockRuntimeBaseUrl,
      headers: getHeaders,
      fetch: fetchFunction,
      modelFamily: settings.modelFamily,
    });

  const createImageModel = (modelId: AmazonBedrockImageModelId) =>
    new AmazonBedrockImageModel(modelId, {
      baseUrl: getAmazonBedrockRuntimeBaseUrl,
      headers: getHeaders,
      fetch: fetchFunction,
    });

  const createRerankingModel = (modelId: AmazonBedrockRerankingModelId) =>
    new AmazonBedrockRerankingModel(modelId, {
      baseUrl: getAmazonBedrockAgentRuntimeBaseUrl,
      region: loadSetting({
        settingValue: options.region,
        settingName: 'region',
        environmentVariableName: 'AWS_REGION',
        description: 'AWS region',
      }),
      headers: getHeaders,
      fetch: fetchFunction,
    });

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createChatModel;
  provider.embedding = createEmbeddingModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbedding = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.image = createImageModel;
  provider.imageModel = createImageModel;
  provider.reranking = createRerankingModel;
  provider.rerankingModel = createRerankingModel;
  provider.tools = anthropicTools;

  return provider;
}

/**
 * Default Amazon Bedrock provider instance.
 */
export const amazonBedrock = createAmazonBedrock();
