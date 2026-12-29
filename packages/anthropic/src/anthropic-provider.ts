import {
  InvalidArgumentError,
  NoSuchModelError,
  type Experimental_BatchV4 as BatchV4,
  type Experimental_DecisionModelV4 as DecisionModelV4,
  type Experimental_ExtractionModelV4 as ExtractionModelV4,
  type FilesV4,
  type LanguageModelV4,
  type ProviderV4,
  type SkillsV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  generateId,
  loadApiKey,
  loadOptionalSetting,
  resolve,
  validateBaseURL,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type Resolvable,
} from '@ai-sdk/provider-utils';
import { Experimental_DecisionLanguageModel as DecisionLanguageModel } from '@ai-sdk/provider-utils/experimental-decision';
import { Experimental_ExtractionLanguageModel as ExtractionLanguageModel } from '@ai-sdk/provider-utils/experimental-extraction';
import { AnthropicFiles } from './files/anthropic-files';
import { AnthropicLanguageModel } from './anthropic-language-model';
import { AnthropicBatch } from './anthropic-batch';
import type {
  AnthropicLanguageModelOptions,
  AnthropicModelId,
} from './anthropic-language-model-options';
import type { AnthropicModelProviderOptions } from './anthropic-provider-options';
import { anthropicTools } from './anthropic-tools';
import { AnthropicSkills } from './skills/anthropic-skills';
import { VERSION } from './version';

const ANTHROPIC_API_URL = 'https://api.anthropic.com';
const ANTHROPIC_API_VERSIONED_URL = `${ANTHROPIC_API_URL}/v1`;

function normalizeBaseURL(baseURL: string | undefined): string | undefined {
  const baseURLWithoutTrailingSlash = withoutTrailingSlash(
    validateBaseURL(baseURL),
  );

  return baseURLWithoutTrailingSlash === ANTHROPIC_API_URL
    ? ANTHROPIC_API_VERSIONED_URL
    : baseURLWithoutTrailingSlash;
}

type AnthropicTypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    {
      anthropic?: AnthropicModelProviderOptions<
        AnthropicLanguageModelOptions,
        MODEL_ID
      >;
    }
  >;

export interface AnthropicProvider extends ProviderV4 {
  /**
   * Creates a model for text generation.
   */
  <MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): AnthropicTypedLanguageModel<MODEL_ID>;

  /**
   * Creates a model for text generation.
   */
  languageModel<MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): AnthropicTypedLanguageModel<MODEL_ID>;

  chat<MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): AnthropicTypedLanguageModel<MODEL_ID>;

  messages<MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): AnthropicTypedLanguageModel<MODEL_ID>;

  /** Creates an experimental Choice/Score/Boolean decision model using Messages. */
  decisionModel<MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): WithProviderOptions<
    DecisionModelV4,
    {
      anthropic?: AnthropicModelProviderOptions<
        AnthropicLanguageModelOptions,
        MODEL_ID
      >;
    }
  >;
  /** @deprecated Use `decisionModel` instead. */
  evaluationModel<MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): WithProviderOptions<
    DecisionModelV4 & { doEvaluate: DecisionModelV4['doDecide'] },
    {
      anthropic?: AnthropicModelProviderOptions<
        AnthropicLanguageModelOptions,
        MODEL_ID
      >;
    }
  >;

  /** Creates an experimental typed field extraction model using Messages. */
  extractionModel<MODEL_ID extends AnthropicModelId>(
    modelId: MODEL_ID,
  ): WithProviderOptions<
    ExtractionModelV4,
    {
      anthropic?: AnthropicModelProviderOptions<
        AnthropicLanguageModelOptions,
        MODEL_ID
      >;
    }
  >;

  experimental_batch(): BatchV4<{ text: AnthropicModelId }>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel(modelId: string): never;

  files(): FilesV4;

  /**
   * Returns a SkillsV4 interface for uploading skills to Anthropic.
   */
  skills(): SkillsV4;

  /**
   * Anthropic-specific computer use tool.
   */
  tools: typeof anthropicTools;
}

export interface AnthropicProviderSettings {
  /** Settings for downloading JSON Lines batch results. */
  batchResultDownloads?: {
    /** Maximum UTF-8 bytes per row, excluding LF. Defaults to 64 MiB. */
    maxLineBytes?: number;
  };

  /**
   * Use a different URL prefix for API calls, e.g. to use proxy servers.
   * The default prefix is `https://api.anthropic.com/v1`.
   */
  baseURL?: string;

  /**
   * API key that is being send using the `x-api-key` header.
   * It defaults to the `ANTHROPIC_API_KEY` environment variable.
   * Only one of `apiKey` or `authToken` is required.
   */
  apiKey?: string;

  /**
   * Auth token that is being sent using the `Authorization: Bearer` header.
   * Can be a string, a promise, or a function returning either. Functions are
   * called before each request to support short-lived tokens and token refresh.
   * Only one of `apiKey` or `authToken` is required.
   */
  authToken?: Resolvable<string>;

  /**
   * Custom headers to include in the requests.
   */
  headers?: Record<string, string>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  generateId?: () => string;

  /**
   * Custom provider name
   * Defaults to 'anthropic.messages'.
   */
  name?: string;
}

/**
 * Create an Anthropic provider instance.
 */
export function createAnthropic(
  options: AnthropicProviderSettings = {},
): AnthropicProvider {
  const baseURL =
    normalizeBaseURL(
      loadOptionalSetting({
        settingValue: options.baseURL,
        environmentVariableName: 'ANTHROPIC_BASE_URL',
      }),
    ) ?? ANTHROPIC_API_VERSIONED_URL;

  const providerName = options.name ?? 'anthropic.messages';
  const supportedUrls = {
    'image/*': [/^https?:\/\/.*$/],
    'application/pdf': [/^https?:\/\/.*$/],
  };

  // Only error if both are explicitly provided in options
  if (options.apiKey && options.authToken) {
    throw new InvalidArgumentError({
      argument: 'apiKey/authToken',
      message:
        'Both apiKey and authToken were provided. Please use only one authentication method.',
    });
  }

  const createHeaders = (authHeaders: Record<string, string>) =>
    withUserAgentSuffix(
      {
        'anthropic-version': '2023-06-01',
        ...authHeaders,
        ...options.headers,
      },
      `ai-sdk-anthropic/${VERSION}`,
    );

  const getHeaders = () => {
    const authToken = options.authToken;

    if (authToken) {
      const token = typeof authToken === 'function' ? authToken() : authToken;
      const createBearerHeaders = (token: string) =>
        createHeaders({ Authorization: `Bearer ${token}` });

      // Keep synchronous credentials serializable across workflow boundaries.
      return typeof token === 'string'
        ? createBearerHeaders(token)
        : resolve(token).then(createBearerHeaders);
    }

    return createHeaders({
      'x-api-key': loadApiKey({
        apiKey: options.apiKey,
        environmentVariableName: 'ANTHROPIC_API_KEY',
        description: 'Anthropic',
      }),
    });
  };

  const languageModelConfig = {
    provider: providerName,
    supportsMessageThreads: true,
    baseURL,
    headers: getHeaders,
    fetch: options.fetch,
    generateId: options.generateId ?? generateId,
    supportedUrls: () => supportedUrls,
  };

  const createChatModel = (modelId: AnthropicModelId) =>
    new AnthropicLanguageModel(modelId, languageModelConfig);

  const createBatch = () =>
    new AnthropicBatch({
      provider: `${providerName.replace(/\.messages$/, '')}.batch`,
      maxLineBytes: options.batchResultDownloads?.maxLineBytes,
      config: languageModelConfig,
      supportedUrls,
    });

  const createSkills = () =>
    new AnthropicSkills({
      provider: `${providerName.replace('.messages', '')}.skills`,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  const provider = function (modelId: AnthropicModelId) {
    if (new.target) {
      throw new Error(
        'The Anthropic model function cannot be called with the new keyword.',
      );
    }

    return createChatModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createChatModel;
  provider.chat = createChatModel;
  provider.messages = createChatModel;
  provider.decisionModel = (modelId: AnthropicModelId) =>
    new DecisionLanguageModel({
      model: createChatModel(modelId),
      provider: `${providerName.replace(/\.messages$/, '')}.decision`,
    });
  provider.evaluationModel =
    provider.decisionModel as AnthropicProvider['evaluationModel'];
  provider.extractionModel = (modelId: AnthropicModelId) =>
    new ExtractionLanguageModel({
      model: createChatModel(modelId),
      provider: `${providerName.replace(/\.messages$/, '')}.extraction`,
      maxFieldsPerCall: 16,
    });
  provider.experimental_batch = createBatch;

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.textEmbeddingModel = provider.embeddingModel;
  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  provider.files = () =>
    new AnthropicFiles({
      provider: providerName,
      baseURL,
      headers: getHeaders,
      fetch: options.fetch,
    });

  provider.skills = createSkills;

  provider.tools = anthropicTools;

  return provider;
}

/**
 * Default Anthropic provider instance.
 */
export const anthropic = createAnthropic();
