import {
  type APICallError,
  type ExtensibleProviderOptions,
  NoSuchModelError,
  type LanguageModelV4,
  type ProviderV4,
  type WithProviderOptions,
} from '@ai-sdk/provider';
import {
  type Resolvable,
  resolveWith,
  generateId,
  withUserAgentSuffix,
  type FetchFunction,
  type ResponseHandler,
} from '@ai-sdk/provider-utils';
import {
  createOpenResponsesExtensionRegistry,
  type OpenResponsesExtensionRegistration,
} from './open-responses-extension';
import { createOpenResponsesTools } from './open-responses-tools';
import { OpenResponsesLanguageModel } from './responses/open-responses-language-model';
import type { OpenResponsesLanguageModelOptions } from './responses/open-responses-language-model-options';
import { VERSION } from './version';
import type { OpenResponsesConfig } from './responses/open-responses-config';

type OpenResponsesTypedLanguageModel<NAME extends string = string> =
  string extends NAME
    ? LanguageModelV4
    : WithProviderOptions<
        LanguageModelV4,
        {
          [K in NAME]?: ExtensibleProviderOptions<OpenResponsesLanguageModelOptions>;
        }
      >;

export interface OpenResponsesProvider<
  NAME extends string = string,
> extends ProviderV4 {
  (modelId: string): OpenResponsesTypedLanguageModel<NAME>;

  languageModel(modelId: string): OpenResponsesTypedLanguageModel<NAME>;

  tools: ReturnType<typeof createOpenResponsesTools>;
}

export interface OpenResponsesProviderSettings<NAME extends string = string> {
  /**
   * URL for the Open Responses API POST endpoint.
   */
  url: string;

  /**
   * Provider name. Used as key for provider options and metadata.
   */
  name: NAME;

  /**
   * API key for authenticating requests.
   * A function is called before each request and may return a promise.
   */
  apiKey?: Resolvable<string>;

  /**
   * Custom headers to include in the requests.
   */
  headers?: Resolvable<Record<string, string | undefined>>;

  /**
   * Custom fetch implementation. You can use it as a middleware to intercept requests,
   * or to provide a custom fetch implementation for e.g. testing.
   */
  fetch?: FetchFunction;

  /**
   * Optional ID generator for generated parts such as URL citation sources.
   */
  generateId?: () => string;

  /**
   * Custom handler for non-successful HTTP responses.
   */
  failedResponseHandler?: ResponseHandler<APICallError>;

  /**
   * Extracts HTTP status and retryability metadata from endpoint-specific
   * response errors. Applies to both generation and streaming errors.
   */
  getResponseErrorMetadata?: OpenResponsesConfig['getResponseErrorMetadata'];

  /**
   * Whether to serialize assistant history using the strict OpenAI Responses
   * input schemas. Assistant messages without an item ID are sent as easy input
   * messages, while messages with an item ID are sent as complete output items.
   *
   * @default false
   */
  strictResponseInput?: boolean;

  /**
   * Provider-tool ID used for caller-executed Open Responses custom tools.
   *
   * @default 'open-responses.custom'
   */
  customToolId?: `${string}.${string}`;

  /**
   * Whether JSON response formats are sent to the endpoint. When disabled,
   * structured output requests produce an unsupported warning and are omitted.
   *
   * @default true
   */
  structuredOutputs?: boolean;

  /**
   * User-agent suffix for requests.
   *
   * @default `ai-sdk-open-responses/<version>`
   */
  userAgentSuffix?: string;

  /**
   * Supported URL patterns by media type that the endpoint can fetch directly.
   *
   * @default `{ 'image/*': [/^https?:\/\/.*$/] }`
   */
  supportedUrls?: OpenResponsesConfig['supportedUrls'];

  /**
   * Optional function to transform the request body before sending it to the
   * endpoint (for example, to inject vendor-specific fields).
   */
  transformRequestBody?: OpenResponsesConfig['transformRequestBody'];

  /**
   * Codecs for Open Responses extension tools, items, and streaming events.
   *
   * @experimental This API may change in a future release.
   */
  experimental_extensions?: readonly OpenResponsesExtensionRegistration[];
}

export function createOpenResponses<NAME extends string = string>(
  options: OpenResponsesProviderSettings<NAME>,
): OpenResponsesProvider<NAME> {
  const providerName = options.name;
  const customToolId = options.customToolId ?? 'open-responses.custom';
  const extensionRegistry = createOpenResponsesExtensionRegistry(
    options.experimental_extensions,
  );

  const getHeaders = () =>
    resolveWith(options.apiKey, apiKey =>
      resolveWith(options.headers, headers =>
        withUserAgentSuffix(
          {
            ...(apiKey
              ? {
                  Authorization: `Bearer ${apiKey}`,
                }
              : {}),
            ...headers,
          },
          options.userAgentSuffix ?? `ai-sdk-open-responses/${VERSION}`,
        ),
      ),
    );

  const createResponsesModel = (modelId: string) => {
    return new OpenResponsesLanguageModel(modelId, {
      provider: `${providerName}.responses`,
      providerOptionsName: providerName,
      headers: getHeaders,
      url: options.url,
      fetch: options.fetch,
      failedResponseHandler: options.failedResponseHandler,
      getResponseErrorMetadata: options.getResponseErrorMetadata,
      generateId: options.generateId ?? (() => generateId()),
      extensionRegistry,
      strictResponseInput: options.strictResponseInput,
      customToolId,
      structuredOutputs: options.structuredOutputs,
      supportedUrls: options.supportedUrls,
      transformRequestBody: options.transformRequestBody,
    });
  };

  const createLanguageModel = (modelId: string) => {
    if (new.target) {
      throw new Error(
        'The OpenAI model function cannot be called with the new keyword.',
      );
    }

    return createResponsesModel(modelId);
  };

  const provider = function (modelId: string) {
    return createLanguageModel(modelId);
  };

  provider.specificationVersion = 'v4' as const;
  provider.languageModel = createLanguageModel;
  provider.tools = createOpenResponsesTools({ customToolId });

  provider.embeddingModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
  };
  provider.imageModel = (modelId: string) => {
    throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
  };

  return provider;
}
