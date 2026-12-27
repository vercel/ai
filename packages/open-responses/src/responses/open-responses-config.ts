import type {
  Resolvable,
  FetchFunction,
  ResponseHandler,
} from '@ai-sdk/provider-utils';
import type {
  APICallError,
  SharedV4ProviderOptions,
  SharedV4Warning,
} from '@ai-sdk/provider';
import type { OpenResponsesExtensionRegistry } from '../open-responses-extension';
import type { ResponseError } from './open-responses-api';

export type OpenResponsesTransformRequestBody = (
  args: Record<string, unknown>,
  context: {
    providerOptions?: SharedV4ProviderOptions;
    warnings: SharedV4Warning[];
  },
) => Record<string, unknown>;

export type OpenResponsesConfig = {
  provider: string;
  providerOptionsName: string;
  url: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  failedResponseHandler?: ResponseHandler<APICallError>;
  getResponseErrorMetadata?: (error: ResponseError) => {
    statusCode?: number;
    isRetryable?: boolean;
  };
  generateId?: () => string;
  extensionRegistry?: OpenResponsesExtensionRegistry;
  strictResponseInput?: boolean;
  customToolId?: `${string}.${string}`;
  structuredOutputs?: boolean;
  supportedUrls?: Record<string, RegExp[]> | (() => Record<string, RegExp[]>);
  transformRequestBody?: OpenResponsesTransformRequestBody;
};
