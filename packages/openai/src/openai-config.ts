import type {
  Resolvable,
  FetchFunction,
  WebSocketConstructor,
} from '@ai-sdk/provider-utils';

type OpenAIHeaders = Record<string, string | undefined>;

type SerializedOpenAIConfig = Omit<Partial<OpenAIConfig>, 'headers'> & {
  headers?: (() => OpenAIHeaders) | OpenAIHeaders;
};

export type OpenAIConfig = {
  provider: string;
  /** Model ID sent to the API. Defaults to the model's reported ID. */
  requestModelId?: string;
  /**
   * `providerOptions` and `providerMetadata` key used by the Responses API
   * model, for providers that are built on it. Defaults to `azure` for Azure
   * providers and `openai` otherwise. Options under `openai` are still
   * accepted when this key is absent.
   */
  providerOptionsName?: string;
  baseURL?: string;
  url: (options: { modelId: string; path: string }) => string;
  headers?: Resolvable<OpenAIHeaders>;
  fetch?: FetchFunction;
  webSocket?: WebSocketConstructor;
  generateId?: () => string;
  /**
   * Whether Responses API message input items must include an explicit
   * `type: 'message'` discriminator.
   *
   * @see https://github.com/vercel/ai/issues/20180
   */
  explicitMessageItemType?: boolean;
  /**
   * Whether the provider supports the
   * `web_search_call.action.sources` Responses API include value.
   *
   * Defaults to `true`.
   */
  supportsWebSearchSourcesInclude?: boolean;
  /**
   * Whether the provider supports the `reasoning.encrypted_content` Responses
   * API include value in requests that continue from a previous response.
   * When `false`, the value is not added automatically to requests with
   * `previousResponseId`.
   *
   * Defaults to `true`.
   */
  supportsEncryptedReasoningWithPreviousResponseId?: boolean;
  /**
   * This is soft-deprecated. Use provider references (e.g. `{ openai: 'file-abc123' }`)
   * in file part data instead. File ID prefixes used to identify file IDs
   * in Responses API. When undefined, all string file data is treated as
   * base64 content.
   *
   * TODO: remove in v8
   */
  fileIdPrefixes?: readonly string[];
};

export function prepareOpenAIConfigForWorkflowDeserialize(
  config: SerializedOpenAIConfig,
): OpenAIConfig {
  if (config.provider == null) {
    throw new Error(
      'OpenAI model is missing provider after workflow deserialization.',
    );
  }

  return {
    ...config,
    provider: config.provider,
    url:
      typeof config.url === 'function'
        ? config.url
        : ({ path }) => {
            if (config.baseURL == null) {
              throw new Error(
                'OpenAI model is missing baseURL after workflow deserialization.',
              );
            }

            return `${config.baseURL}${path}`;
          },
    headers:
      typeof config.headers === 'function'
        ? config.headers
        : config.headers == null
          ? undefined
          : () => config.headers as OpenAIHeaders,
  };
}
