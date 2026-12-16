import type { OpenAILanguageModelResponsesOptions } from '@ai-sdk/openai';
import {
  OpenAIChatLanguageModel,
  OpenAICompletionLanguageModel,
  OpenAIEmbeddingModel,
  OpenAIImageModel,
  OpenAIResponsesLanguageModel,
  OpenAISpeechModel,
  OpenAITranscriptionModel,
  openaiImageModelEditOptionsShape,
  openaiImageModelGenerationOptionsShape,
  openaiSpeechModelOptionsShape,
  openAITranscriptionModelOptionsShape,
  type OpenAIEmbeddingModelOptions,
  type OpenAIEmbeddingModelProviderOptions,
  type OpenAIImageModelProviderOptions,
  type OpenAILanguageModelChatOptions,
  type OpenAILanguageModelCompletionOptions,
  type OpenAIModelProviderOptions,
  type OpenAISpeechModelOptions,
  type OpenAITranscriptionModelOptions,
} from '@ai-sdk/openai/internal';
import {
  DeepSeekChatLanguageModel,
  type DeepSeekLanguageModelChatOptions,
  type DeepSeekModelProviderOptions,
} from '@ai-sdk/deepseek/internal';
import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
  type EmbeddingModelV4,
  type ExtensibleProviderOptions,
  type LanguageModelV4,
  type ProviderV4,
  type ImageModelV4,
  type ImageModelV4MaxImagesPerCallOptions,
  type SharedV4ProviderOptions,
  type SharedV4Warning,
  type SpeechModelV4,
  type TranscriptionModelV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  isValidHostnamePart,
  loadApiKey,
  loadSetting,
  normalizeHeaders,
  parseProviderOptions,
  resolveWith,
  serializeModelOptions,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  withoutTrailingSlash,
  withUserAgentSuffix,
  type FetchFunction,
  type Resolvable,
  type WebSocketConstructor,
} from '@ai-sdk/provider-utils';
import {
  azureImageModelOptions,
  isMAIImageModel,
  type AzureImageModelOptions,
} from './azure-image-model-options';
import { AzureMaiImageModel } from './azure-mai-image-model';
import { AzureMaiTranscriptionModel } from './azure-mai-transcription-model';
import { azureOpenaiTools } from './azure-openai-tools';
import {
  azureSpeechModelOptions,
  getMAIVoiceModel,
  type AzureSpeechModelOptions,
} from './azure-speech-model-options';
import { azureSpeechSpeechModelOptionsShape } from './azure-speech-speech-model-options';
import { AzureSpeechSpeechModel } from './azure-speech-speech-model';
import { AzureSpeechTranscriptionModel } from './azure-speech-transcription-model';
import { azureSpeechTranscriptionModelOptionsShape } from './azure-speech-transcription-model-options';
import {
  azureTranscriptionModelOptions,
  getMAITranscribeModel,
  isMAITranscribeStreaming,
  type AzureTranscriptionModelOptions,
} from './azure-transcription-model-options';
import { VERSION } from './version';

export interface AzureOpenAILanguageModelSettings<
  MODEL_ID extends string = string,
> {
  /**
   * Underlying model ID used for reported identity and capability detection.
   * Defaults to the deployment ID. Requests always use the deployment ID.
   */
  modelId?: MODEL_ID;
}

type AzureOpenAITypedLanguageModel<
  OPTIONS,
  MODEL_ID extends string = string,
> = WithProviderOptions<
  LanguageModelV4,
  { openai?: OpenAIModelProviderOptions<OPTIONS, MODEL_ID> }
>;

type AzureDeepSeekTypedLanguageModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    LanguageModelV4,
    {
      azure?: DeepSeekModelProviderOptions<
        DeepSeekLanguageModelChatOptions,
        MODEL_ID
      >;
      deepseek?: DeepSeekModelProviderOptions<
        DeepSeekLanguageModelChatOptions,
        MODEL_ID
      >;
    }
  >;

type AzureEmbeddingTypedModel<MODEL_ID extends string = string> =
  WithProviderOptions<
    EmbeddingModelV4,
    {
      openai?: OpenAIEmbeddingModelProviderOptions<
        OpenAIEmbeddingModelOptions,
        MODEL_ID
      >;
    }
  >;

type AzureDualModel<MODEL, AZURE_OPTIONS, OPENAI_OPTIONS> = WithProviderOptions<
  MODEL,
  {
    azure?: ExtensibleProviderOptions<AZURE_OPTIONS>;
    openai?: ExtensibleProviderOptions<OPENAI_OPTIONS>;
  }
>;

export interface AzureOpenAIProvider extends ProviderV4 {
  /**
   * Creates a Responses API model. The optional model ID is used for reported
   * identity and capability detection; requests always use the deployment ID.
   */
  <
    DEPLOYMENT_ID extends string = string,
    MODEL_ID extends string = DEPLOYMENT_ID,
  >(
    deploymentId: DEPLOYMENT_ID,
    settings?: AzureOpenAILanguageModelSettings<MODEL_ID>,
  ): AzureOpenAITypedLanguageModel<
    OpenAILanguageModelResponsesOptions,
    MODEL_ID
  >;

  /**
   * Creates an Azure OpenAI responses API model for text generation.
   * The optional model ID is used for reported identity and capability detection.
   */
  languageModel<
    DEPLOYMENT_ID extends string = string,
    MODEL_ID extends string = DEPLOYMENT_ID,
  >(
    deploymentId: DEPLOYMENT_ID,
    settings?: AzureOpenAILanguageModelSettings<MODEL_ID>,
  ): AzureOpenAITypedLanguageModel<
    OpenAILanguageModelResponsesOptions,
    MODEL_ID
  >;

  /**
   * Creates an Azure OpenAI chat model for text generation.
   * The optional model ID is used for reported identity and capability detection.
   */
  chat<
    DEPLOYMENT_ID extends string = string,
    MODEL_ID extends string = DEPLOYMENT_ID,
  >(
    deploymentId: DEPLOYMENT_ID,
    settings?: AzureOpenAILanguageModelSettings<MODEL_ID>,
  ): AzureOpenAITypedLanguageModel<OpenAILanguageModelChatOptions, MODEL_ID>;

  /**
   * Creates an Azure-hosted DeepSeek chat model for text generation.
   */
  deepseek<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): AzureDeepSeekTypedLanguageModel<DEPLOYMENT_ID>;

  /**
   * Creates an Azure OpenAI responses API model for text generation.
   * The optional model ID is used for reported identity and capability detection.
   */
  responses<
    DEPLOYMENT_ID extends string = string,
    MODEL_ID extends string = DEPLOYMENT_ID,
  >(
    deploymentId: DEPLOYMENT_ID,
    settings?: AzureOpenAILanguageModelSettings<MODEL_ID>,
  ): AzureOpenAITypedLanguageModel<
    OpenAILanguageModelResponsesOptions,
    MODEL_ID
  >;

  /**
   * Creates an Azure OpenAI completion model for text generation.
   * The optional model ID is used for reported identity.
   */
  completion(
    deploymentId: string,
    settings?: AzureOpenAILanguageModelSettings,
  ): AzureOpenAITypedLanguageModel<OpenAILanguageModelCompletionOptions>;

  /**
   * Creates an Azure OpenAI model for text embeddings.
   */
  embedding<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): AzureEmbeddingTypedModel<DEPLOYMENT_ID>;

  /**
   * Creates an Azure OpenAI model for text embeddings.
   */
  embeddingModel<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): AzureEmbeddingTypedModel<DEPLOYMENT_ID>;

  /**
   * @deprecated Use `embedding` instead.
   */
  textEmbedding<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): AzureEmbeddingTypedModel<DEPLOYMENT_ID>;

  /**
   * @deprecated Use `embeddingModel` instead.
   */
  textEmbeddingModel<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): AzureEmbeddingTypedModel<DEPLOYMENT_ID>;

  /**
   * Creates an Azure image model. MAI-Image models use the MAI image API by
   * default; other IDs use OpenAI. Override with providerOptions.azure.api.
   */
  image<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): WithProviderOptions<
    ImageModelV4,
    {
      azure?: ExtensibleProviderOptions<AzureImageModelOptions>;
      openai?: OpenAIImageModelProviderOptions<DEPLOYMENT_ID>;
    }
  >;

  /**
   * Creates an Azure image model. Alias of `image`.
   */
  imageModel<DEPLOYMENT_ID extends string = string>(
    deploymentId: DEPLOYMENT_ID,
  ): WithProviderOptions<
    ImageModelV4,
    {
      azure?: ExtensibleProviderOptions<AzureImageModelOptions>;
      openai?: OpenAIImageModelProviderOptions<DEPLOYMENT_ID>;
    }
  >;

  /**
   * Creates an Azure transcription model. MAI-Transcribe models use the Speech
   * API and MAI-Transcribe-2-Streaming the MAI realtime API by default; other
   * IDs use OpenAI. Override with providerOptions.azure.api.
   */
  transcription(
    deploymentId: string,
  ): AzureDualModel<
    TranscriptionModelV4,
    AzureTranscriptionModelOptions,
    OpenAITranscriptionModelOptions
  >;

  /**
   * Creates an Azure transcription model. Alias of `transcription`.
   */
  transcriptionModel(
    deploymentId: string,
  ): AzureDualModel<
    TranscriptionModelV4,
    AzureTranscriptionModelOptions,
    OpenAITranscriptionModelOptions
  >;

  /**
   * Creates an Azure speech generation model. MAI-Voice models use the Speech
   * API by default; other IDs use OpenAI. Override with providerOptions.azure.api.
   */
  speech(
    deploymentId: string,
  ): AzureDualModel<
    SpeechModelV4,
    AzureSpeechModelOptions,
    OpenAISpeechModelOptions
  >;

  /**
   * Creates an Azure speech generation model. Alias of `speech`.
   */
  speechModel(
    deploymentId: string,
  ): AzureDualModel<
    SpeechModelV4,
    AzureSpeechModelOptions,
    OpenAISpeechModelOptions
  >;

  /**
   * AzureOpenAI-specific tools.
   */
  tools: typeof azureOpenaiTools;
}

export interface AzureOpenAIProviderSettings {
  /**
   * Name of the Azure OpenAI resource. Either this or `baseURL` can be used.
   *
   * The resource name is used in the assembled URL: `https://{resourceName}.openai.azure.com/openai/v1{path}`.
   * It must be a single DNS label (letters, digits, and hyphens).
   */
  resourceName?: string;

  /**
   * Use a different URL prefix for API calls, e.g. to use proxy servers. Either this or `resourceName` can be used.
   * When a baseURL is provided, the resourceName is ignored.
   *
   * With an unversioned Azure OpenAI baseURL, the resolved URL is `{baseURL}/v1{path}`.
   * Azure OpenAI base URLs that already end in `/openai/v1` are used as-is.
   * With a non-Azure custom gateway baseURL, the resolved URL is `{baseURL}{path}`.
   */
  baseURL?: string;

  /**
   * API key for authenticating requests. A callback is resolved before each request.
   */
  apiKey?: Resolvable<string>;

  /**
   * A function that returns an access token for Microsoft Entra
   * (formerly known as Azure Active Directory), which will be invoked
   * on every request.
   */
  tokenProvider?: (() => Promise<string>) | undefined;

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
   * Custom api version to use. Defaults to `v1`.
   * Complete v1 base URLs are used as-is.
   */
  apiVersion?: string;

  /**
   * Use deployment-based URLs for specific model types. Set to true to use legacy deployment format:
   * `{baseURL}/deployments/{deploymentId}{path}?api-version={apiVersion}` instead of
   * `{baseURL}/v1{path}?api-version={apiVersion}`.
   */
  useDeploymentBasedUrls?: boolean;

  /**
   * URL prefix for Azure Speech (MAI-Transcribe transcription and MAI-Voice
   * speech), e.g. a regional endpoint like
   * `https://eastus.api.cognitive.microsoft.com`.
   * Defaults to `https://{resourceName}.cognitiveservices.azure.com`.
   * Speech requests do not use `baseURL` or `apiVersion`.
   */
  speechBaseURL?: string;

  /**
   * URL prefix for MAI APIs (MAI-Image, MAI-Transcribe-2-Streaming). Defaults
   * to `https://{resourceName}.services.ai.azure.com/mai/v1`.
   */
  maiBaseURL?: string;

  /**
   * Custom WebSocket implementation for MAI streaming transcription, e.g.
   * `ws` in Node.js. With a custom implementation the API key is sent as a
   * header; otherwise it is sent as the `api-key` query parameter. Entra ID
   * tokens require a custom implementation; streaming rejects them otherwise.
   */
  webSocket?: WebSocketConstructor;
}

function getAzureOpenAIBaseURLInfo(baseURL: string | undefined) {
  if (baseURL == null) {
    return {
      isAzureOpenAI: true,
      isFoundryProject: false,
      isVersioned: false,
    };
  }

  const url = new URL(baseURL);
  const hostname = url.hostname;
  const isAzureOpenAI =
    hostname.endsWith('.openai.azure.com') ||
    hostname.endsWith('.services.ai.azure.com') ||
    hostname.endsWith('.cognitiveservices.azure.com');
  const pathname = url.pathname.replace(/\/+$/, '');

  return {
    isAzureOpenAI,
    isFoundryProject:
      hostname.endsWith('.services.ai.azure.com') &&
      pathname.startsWith('/api/projects/'),
    isVersioned: isAzureOpenAI && pathname.toLowerCase().endsWith('/openai/v1'),
  };
}

/**
 * Create an Azure OpenAI provider instance.
 */
export function createAzure(
  options: AzureOpenAIProviderSettings = {},
): AzureOpenAIProvider {
  const tokenProvider = options.tokenProvider;

  if (options.apiKey && tokenProvider) {
    throw new InvalidArgumentError({
      argument: 'apiKey/tokenProvider',
      message:
        'Both apiKey and tokenProvider were provided. Please use only one authentication method.',
    });
  }

  const getHeaders = (api: 'openai' | 'speech' | 'mai' = 'openai') =>
    resolveWith(tokenProvider ? undefined : options.apiKey, apiKey => {
      const authHeaders = tokenProvider
        ? {}
        : {
            [api === 'speech' ? 'Ocp-Apim-Subscription-Key' : 'api-key']:
              loadApiKey({
                apiKey,
                environmentVariableName: 'AZURE_API_KEY',
                description:
                  api === 'speech'
                    ? 'Azure Speech'
                    : api === 'mai'
                      ? 'Azure MAI'
                      : 'Azure OpenAI',
              }),
          };

      return withUserAgentSuffix(
        {
          ...authHeaders,
          ...options.headers,
        },
        `ai-sdk-azure/${VERSION}`,
      );
    });

  const fetch: FetchFunction | undefined = tokenProvider
    ? async (input, init) => {
        const headers = normalizeHeaders(init?.headers);

        if (headers.authorization == null) {
          headers.authorization = `Bearer ${await tokenProvider()}`;
        }

        return (options.fetch ?? globalThis.fetch)(input, {
          ...init,
          headers,
        });
      }
    : options.fetch;

  const getResourceName = () => {
    const resourceName = loadSetting({
      settingValue: options.resourceName,
      settingName: 'resourceName',
      environmentVariableName: 'AZURE_RESOURCE_NAME',
      description: 'Azure OpenAI resource name',
    });

    // The resource name becomes part of the request host, so only a DNS label
    // is accepted (e.g. `user@internal:8080/#` would rewrite the host).
    if (!isValidHostnamePart(resourceName)) {
      throw new InvalidArgumentError({
        argument: 'resourceName',
        message:
          'Invalid Azure resource name. Expected a single DNS label (letters, digits, and hyphens). Use `baseURL` for custom endpoints.',
      });
    }

    return resourceName;
  };

  const apiVersion = options.apiVersion ?? 'v1';
  const {
    isAzureOpenAI,
    isFoundryProject,
    isVersioned: isAzureOpenAIVersioned,
  } = getAzureOpenAIBaseURLInfo(options.baseURL);

  const url = ({ path, modelId }: { path: string; modelId: string }) => {
    const baseUrlPrefix = withoutTrailingSlash(
      options.baseURL ?? `https://${getResourceName()}.openai.azure.com/openai`,
    );

    let fullUrl: URL;
    if (options.useDeploymentBasedUrls) {
      // Use deployment-based format for compatibility with certain Azure OpenAI models
      fullUrl = new URL(`${baseUrlPrefix}/deployments/${modelId}${path}`);
    } else if (!isAzureOpenAI || isAzureOpenAIVersioned) {
      // Custom gateways can own Azure routing and versioning themselves.
      // Complete Azure OpenAI v1 URLs also own their versioning.
      fullUrl = new URL(`${baseUrlPrefix}${path}`);
    } else {
      // Use v1 API format - no deployment ID in URL
      fullUrl = new URL(`${baseUrlPrefix}/v1${path}`);
    }

    if (
      options.useDeploymentBasedUrls ||
      (isAzureOpenAI && !isAzureOpenAIVersioned && !isFoundryProject)
    ) {
      fullUrl.searchParams.set('api-version', apiVersion);
    }

    return fullUrl.toString();
  };

  const createChatModel = (
    deploymentId: string,
    settings?: AzureOpenAILanguageModelSettings,
  ) =>
    new OpenAIChatLanguageModel(settings?.modelId ?? deploymentId, {
      provider: 'azure.chat',
      requestModelId: deploymentId,
      url,
      headers: getHeaders,
      fetch,
    });

  const createDeepSeekModel = (deploymentName: string) =>
    new DeepSeekChatLanguageModel(deploymentName, {
      provider: 'azure.deepseek',
      url,
      headers: getHeaders,
      fetch,
      supportsPenaltySampling: true,
      supportsThinking: false,
      // json_object with thinking enabled makes Azure return the JSON in reasoning_content with empty content
      supportsStructuredOutputs: true,
    });

  const createCompletionModel = (
    deploymentId: string,
    settings?: AzureOpenAILanguageModelSettings,
  ) =>
    new OpenAICompletionLanguageModel(settings?.modelId ?? deploymentId, {
      provider: 'azure.completion',
      requestModelId: deploymentId,
      url,
      headers: getHeaders,
      fetch,
    });

  const createEmbeddingModel = (modelId: string) =>
    new OpenAIEmbeddingModel(modelId, {
      provider: 'azure.embeddings',
      headers: getHeaders,
      url,
      fetch,
    });

  const createResponsesModel = (
    deploymentId: string,
    settings?: AzureOpenAILanguageModelSettings,
  ) =>
    new OpenAIResponsesLanguageModel(settings?.modelId ?? deploymentId, {
      provider: 'azure.responses',
      requestModelId: deploymentId,
      url,
      headers: getHeaders,
      fetch,
      explicitMessageItemType: isFoundryProject,
      // Soft-deprecated. TODO: remove in v8
      fileIdPrefixes: ['assistant-'],
    });

  const maiBaseURL = () =>
    withoutTrailingSlash(options.maiBaseURL) ??
    `https://${getResourceName()}.services.ai.azure.com/mai/v1`;

  // Always provide a raw delegate, including when no custom fetch is set, so
  // file downloads cannot fall back to the token-injecting API fetch wrapper.
  const downloadFetch: FetchFunction = (input, init) =>
    (options.fetch ?? globalThis.fetch)(input, init);

  const createImageModel = (modelId: string) =>
    new AzureImageModel(
      modelId,
      options,
      new OpenAIImageModel(modelId, {
        provider: 'azure.image',
        url,
        headers: getHeaders,
        fetch,
        downloadFetch,
        // Azure model IDs are user-defined deployment names, so OpenAI model
        // family capabilities cannot be inferred from them.
        imageInputCapabilities: {
          supportsFileInputs: undefined,
          supportsMaskInputs: undefined,
        },
      }),
      new AzureMaiImageModel(modelId, {
        url: path => `${maiBaseURL()}${path}`,
        headers: () => getHeaders('mai'),
        fetch,
        downloadFetch,
      }),
    );

  const speechBaseURL = () =>
    withoutTrailingSlash(options.speechBaseURL) ??
    `https://${getResourceName()}.cognitiveservices.azure.com`;

  const createTranscriptionModel = (modelId: string) =>
    new AzureTranscriptionModel(
      modelId,
      options,
      new OpenAITranscriptionModel(modelId, {
        provider: 'azure.transcription',
        url,
        headers: getHeaders,
        fetch,
      }),
      new AzureSpeechTranscriptionModel(modelId, {
        url: () =>
          `${speechBaseURL()}/speechtotext/transcriptions:transcribe?api-version=2025-10-15`,
        headers: () => getHeaders('speech'),
        fetch,
      }),
      new AzureMaiTranscriptionModel(modelId, {
        url: () => `${maiBaseURL()}/realtime?intent=transcription`,
        headers: async () =>
          tokenProvider
            ? {
                authorization: `Bearer ${await tokenProvider()}`,
                ...(await getHeaders('mai')),
              }
            : getHeaders('mai'),
        webSocket: options.webSocket,
      }),
    );

  const createSpeechModel = (modelId: string) =>
    new AzureSpeechModel(
      modelId,
      options,
      new OpenAISpeechModel(modelId, {
        provider: 'azure.speech',
        url,
        headers: getHeaders,
        fetch,
      }),
      new AzureSpeechSpeechModel(modelId, {
        url: () => `${speechBaseURL()}/tts/cognitiveservices/v1`,
        headers: () => getHeaders('speech'),
        fetch,
      }),
    );

  const provider = function (
    deploymentId: string,
    settings?: AzureOpenAILanguageModelSettings,
  ) {
    if (new.target) {
      throw new Error(
        'The Azure OpenAI model function cannot be called with the new keyword.',
      );
    }

    return createResponsesModel(deploymentId, settings);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createResponsesModel;
  provider.chat = createChatModel;
  provider.deepseek = createDeepSeekModel;
  provider.completion = createCompletionModel;
  provider.embedding = createEmbeddingModel;
  provider.embeddingModel = createEmbeddingModel;
  provider.textEmbedding = createEmbeddingModel;
  provider.textEmbeddingModel = createEmbeddingModel;
  provider.image = createImageModel;
  provider.imageModel = createImageModel;
  provider.responses = createResponsesModel;
  provider.transcription = createTranscriptionModel;
  provider.transcriptionModel = createTranscriptionModel;
  provider.speech = createSpeechModel;
  provider.speechModel = createSpeechModel;
  provider.tools = azureOpenaiTools;
  return provider;
}

/**
 * Default Azure OpenAI provider instance.
 */
export const azure = createAzure();

// Resolves the API per request: providerOptions also reach this model via Gateway.
class AzureTranscriptionModel implements TranscriptionModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'azure.transcription';

  constructor(
    readonly modelId: string,
    private readonly config: AzureOpenAIProviderSettings,
    private readonly openai: OpenAITranscriptionModel,
    private readonly speech: AzureSpeechTranscriptionModel,
    private readonly mai: AzureMaiTranscriptionModel,
  ) {}

  static [WORKFLOW_SERIALIZE](model: AzureTranscriptionModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: AzureOpenAIProviderSettings;
  }) {
    return createAzure(options.config).transcription(options.modelId);
  }

  async doGenerate(options: Parameters<TranscriptionModelV4['doGenerate']>[0]) {
    const { api, speechOptions, maiOptions, openaiOptions } =
      await this.getOptions(options.providerOptions);
    if (api === 'mai') {
      return this.mai.doGenerate();
    }
    if (api === 'speech') {
      const result = await this.speech.doGenerate(options, speechOptions);
      return {
        ...result,
        warnings: [
          ...result.warnings,
          ...maiOnlyWarnings(maiOptions),
          ...openaiTranscriptionOnlyWarnings(openaiOptions),
        ],
      };
    }

    const result = await this.openai.doGenerate(
      withAzureOptionsForOpenAI(options, openaiOptions),
    );
    return {
      ...result,
      warnings: [...result.warnings, ...speechOnlyWarnings(speechOptions)],
    };
  }

  async doStream(
    options: Parameters<NonNullable<TranscriptionModelV4['doStream']>>[0],
  ) {
    const { api, speechOptions, maiOptions, openaiOptions } =
      await this.getOptions(options.providerOptions);
    if (api === 'speech') {
      throw new UnsupportedFunctionalityError({
        functionality: 'streaming transcription with the Azure Speech API',
      });
    }
    if (api === 'mai') {
      return this.mai.doStream(options, maiOptions, [
        ...speechOnlyWarnings(speechOptions),
        ...openaiTranscriptionOnlyWarnings(openaiOptions),
      ]);
    }
    return this.openai.doStream(
      withAzureOptionsForOpenAI(options, openaiOptions),
    );
  }

  private async getOptions(
    providerOptions: Parameters<
      TranscriptionModelV4['doGenerate']
    >[0]['providerOptions'],
  ) {
    const { api, language, ...options } =
      (await parseProviderOptions({
        provider: 'azure',
        providerOptions,
        schema: azureTranscriptionModelOptions,
      })) ?? {};
    return {
      api:
        api ??
        (isMAITranscribeStreaming(this.modelId)
          ? ('mai' as const)
          : getMAITranscribeModel(this.modelId)
            ? ('speech' as const)
            : ('openai' as const)),
      speechOptions: pickKeys(
        options,
        azureSpeechTranscriptionModelOptionsShape(),
      ),
      maiOptions: language != null ? { language } : {},
      openaiOptions: pickAzureOptions(
        providerOptions,
        openAITranscriptionModelOptionsShape(),
      ),
    };
  }
}

// Resolves the API per request: providerOptions also reach this model via Gateway.
class AzureSpeechModel implements SpeechModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'azure.speech';

  constructor(
    readonly modelId: string,
    private readonly config: AzureOpenAIProviderSettings,
    private readonly openai: OpenAISpeechModel,
    private readonly speech: AzureSpeechSpeechModel,
  ) {}

  static [WORKFLOW_SERIALIZE](model: AzureSpeechModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: AzureOpenAIProviderSettings;
  }) {
    return createAzure(options.config).speech(options.modelId);
  }

  async doGenerate(options: Parameters<SpeechModelV4['doGenerate']>[0]) {
    const { api, ...parsedOptions } =
      (await parseProviderOptions({
        provider: 'azure',
        providerOptions: options.providerOptions,
        schema: azureSpeechModelOptions,
      })) ?? {};
    const speechOptions = pickKeys(
      parsedOptions,
      azureSpeechSpeechModelOptionsShape(),
    );
    const openaiOptions = pickAzureOptions(
      options.providerOptions,
      openaiSpeechModelOptionsShape(),
    );
    if (
      (api ?? (getMAIVoiceModel(this.modelId) ? 'speech' : 'openai')) ===
      'speech'
    ) {
      const result = await this.speech.doGenerate(options, speechOptions);
      return {
        ...result,
        warnings: [
          ...result.warnings,
          ...unsupportedOptionWarnings(
            openaiOptions,
            'This option requires the OpenAI speech API.',
          ),
        ],
      };
    }

    const result = await this.openai.doGenerate(
      withAzureOptionsForOpenAI(options, openaiOptions),
    );
    return {
      ...result,
      warnings: [...result.warnings, ...speechOnlyWarnings(speechOptions)],
    };
  }
}

// Resolves the API per request: providerOptions also reach this model via Gateway.
class AzureImageModel implements ImageModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'azure.image';

  constructor(
    readonly modelId: string,
    private readonly config: AzureOpenAIProviderSettings,
    private readonly openai: OpenAIImageModel,
    private readonly mai: AzureMaiImageModel,
  ) {}

  // Capabilities follow the default route; an `api` override is per request.
  private get defaultModel() {
    return isMAIImageModel(this.modelId) ? this.mai : this.openai;
  }

  maxImagesPerCall(options?: ImageModelV4MaxImagesPerCallOptions): number {
    const azureOptions = options?.providerOptions?.azure;
    const api =
      azureOptions != null && typeof azureOptions === 'object'
        ? azureOptions.api
        : undefined;
    if ((api ?? (isMAIImageModel(this.modelId) ? 'mai' : 'openai')) === 'mai') {
      return this.mai.maxImagesPerCall;
    }
    if (
      azureOptions != null &&
      typeof azureOptions === 'object' &&
      azureOptions.outputFormat === 'svg'
    ) {
      return 1;
    }
    return this.openai.maxImagesPerCall(options);
  }

  get supportsFileInputs() {
    return this.defaultModel.supportsFileInputs;
  }

  get supportsMaskInputs() {
    return this.defaultModel.supportsMaskInputs;
  }

  static [WORKFLOW_SERIALIZE](model: AzureImageModel) {
    return serializeModelOptions({
      modelId: model.modelId,
      config: model.config,
    });
  }

  static [WORKFLOW_DESERIALIZE](options: {
    modelId: string;
    config: AzureOpenAIProviderSettings;
  }) {
    return createAzure(options.config).image(options.modelId);
  }

  async doGenerate(options: Parameters<ImageModelV4['doGenerate']>[0]) {
    // `background` is shared with the OpenAI API, so it is not MAI-only.
    const { api, background, ...maiOnlyOptions } =
      (await parseProviderOptions({
        provider: 'azure',
        providerOptions: options.providerOptions,
        schema: azureImageModelOptions,
      })) ?? {};
    if ((api ?? (isMAIImageModel(this.modelId) ? 'mai' : 'openai')) === 'mai') {
      if (background !== 'auto') {
        return this.mai.doGenerate(options, { ...maiOnlyOptions, background });
      }
      const result = await this.mai.doGenerate(options, maiOnlyOptions);
      return {
        ...result,
        warnings: [
          ...result.warnings,
          {
            type: 'unsupported',
            feature: 'providerOptions.azure.background',
            details:
              "The MAI image API supports 'transparent' and 'opaque' backgrounds.",
          } satisfies SharedV4Warning,
        ],
      };
    }

    const result = await this.openai.doGenerate(
      withAzureOptionsForOpenAI(
        options,
        pickAzureOptions(
          options.providerOptions,
          options.files != null
            ? openaiImageModelEditOptionsShape()
            : openaiImageModelGenerationOptionsShape(),
        ),
      ),
    );
    return {
      ...result,
      warnings: [
        ...result.warnings,
        ...unsupportedOptionWarnings(
          maiOnlyOptions,
          'This option requires the MAI image API.',
        ),
      ],
    };
  }
}

/**
 * Picks the options that the given schema shape accepts from the raw `azure`
 * provider options. Raw values are used so schema defaults are not injected;
 * the OpenAI model validates them again.
 */
function pickAzureOptions(
  providerOptions: SharedV4ProviderOptions | undefined,
  shape: Record<string, unknown>,
): Record<string, unknown> {
  return pickKeys(providerOptions?.azure ?? {}, shape);
}

function pickKeys(
  options: Record<string, unknown>,
  shape: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(options).filter(
      ([key, value]) => Object.hasOwn(shape, key) && value !== undefined,
    ),
  );
}

/**
 * Azure OpenAI deployments accept their OpenAI API options under `azure` as
 * well as `openai`. Both are merged into `openai` for the OpenAI model; `azure`
 * wins, like it does for Azure chat and completion models.
 */
function withAzureOptionsForOpenAI<
  OPTIONS extends { providerOptions?: SharedV4ProviderOptions },
>(options: OPTIONS, azureOptions: Record<string, unknown>): OPTIONS {
  if (Object.keys(azureOptions).length === 0) {
    return options;
  }

  return {
    ...options,
    providerOptions: {
      ...options.providerOptions,
      openai: {
        ...options.providerOptions?.openai,
        ...azureOptions,
      } as SharedV4ProviderOptions[string],
    },
  };
}

function openaiTranscriptionOnlyWarnings(options: Record<string, unknown>) {
  // `language` is shared with MAI and reported by `maiOnlyWarnings`.
  const { language: _language, ...openaiOnlyOptions } = options;
  return unsupportedOptionWarnings(
    openaiOnlyOptions,
    'This option requires the OpenAI transcription API.',
  );
}

function speechOnlyWarnings(options: Record<string, unknown>) {
  return unsupportedOptionWarnings(
    options,
    'This option requires the Azure Speech API.',
  );
}

function maiOnlyWarnings(options: Record<string, unknown>) {
  return unsupportedOptionWarnings(
    options,
    'This option requires MAI streaming transcription.',
  );
}

function unsupportedOptionWarnings(
  options: Record<string, unknown>,
  details: string,
): SharedV4Warning[] {
  return Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => ({
      type: 'unsupported',
      feature: `providerOptions.azure.${key}`,
      details,
    }));
}
