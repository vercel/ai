import type {
  Experimental_BatchV4 as BatchV4,
  Experimental_BatchV4Error as BatchV4Error,
  Experimental_BatchV4ModelIds as BatchV4ModelIds,
  Experimental_BatchV4StartResult as BatchV4StartResult,
  Experimental_BatchV4Status as BatchV4Status,
  ImageModelV4ProviderMetadata,
  ProviderV4,
} from '@ai-sdk/provider';
import type {
  Context,
  InferToolSetContext,
  ProviderOptions,
  ToolSet,
} from '@ai-sdk/provider-utils';
import type { ContentPart } from '../generate-text/content-part';
import type { Output } from '../generate-text/output';
import type { InferCompleteOutput } from '../generate-text/output-utils';
import type { ToolOrder } from '../generate-text/tool-order';
import type { LanguageModelCallOptions } from '../prompt/language-model-call-options';
import type { Prompt } from '../prompt/prompt';
import type { FinishReason, ToolChoice } from '../types/language-model';
import type { ProviderMetadata } from '../types/provider-metadata';
import type { ImageModelUsage, LanguageModelUsage } from '../types/usage';
import type { GenerateImagePrompt } from '../generate-image/generate-image';
import type { GeneratedFile } from '../generate-text/generated-file';
import type { ImageModelResponseMetadata } from '../types/image-model-response-metadata';
import type { Warning } from '../types/warning';
import type { TelemetryOptions } from '../telemetry/telemetry-options';
import type { Callback } from '../util/callback';
import type { BatchEndEvent, BatchStartEvent } from './batch-events';

/**
 * Provider or lower-level batch interface used for batch processing.
 */
export type BatchProvider = ProviderV4 | BatchV4;

type InferBatchModelIds<PROVIDER extends BatchProvider> =
  PROVIDER extends BatchV4<infer MODEL_IDS>
    ? MODEL_IDS
    : PROVIDER extends { experimental_batch(): BatchV4<infer MODEL_IDS> }
      ? MODEL_IDS
      : BatchV4ModelIds;

/**
 * The persisted reference for a batch.
 */
export type BatchReference = {
  readonly version: 2;
  readonly id: string;
  readonly provider: string;
};

/**
 * Serializable error information for a batch or batch item.
 */
export type BatchError = BatchV4Error;

/**
 * The latest normalized lifecycle status for a batch.
 */
export type BatchStatus = BatchV4Status;

/**
 * A batch and its latest normalized lifecycle status.
 */
export type Batch = BatchReference & BatchStatus;

/**
 * One text generation request within a batch.
 */
export type TextBatchRequest<
  ModelId extends string = string,
  TOOLS extends ToolSet = ToolSet,
> = Prompt &
  LanguageModelCallOptions & {
    id: string;
    type: 'text';
    model: ModelId;
    tools?: TOOLS;
    toolChoice?: ToolChoice<NoInfer<TOOLS>>;
    toolOrder?: ToolOrder<TOOLS>;
    toolsContext?: InferToolSetContext<TOOLS>;
    providerOptions?: ProviderOptions;
  };

/**
 * One image generation request within a batch.
 */
export type ImageBatchRequest<ModelId extends string = string> = {
  id: string;
  type: 'image';
  model: ModelId;
  prompt: GenerateImagePrompt;
  n?: number;
  size?: `${number}x${number}`;
  aspectRatio?: `${number}:${number}`;
  seed?: number;
  providerOptions?: ProviderOptions;
};

/**
 * One request within a batch, discriminated by modality.
 */
export type BatchRequest<
  ModelIds extends BatchV4ModelIds = BatchV4ModelIds,
  TOOLS extends ToolSet = ToolSet,
> =
  | TextBatchRequest<ModelIds['text'] & string, TOOLS>
  | ImageBatchRequest<ModelIds['image'] & string>;

type BatchCallOptions<
  OPERATION extends BatchStartEvent['operationId'],
  RUNTIME_CONTEXT extends Context,
> = {
  /** Telemetry settings for this operation. */
  telemetry?: TelemetryOptions<RUNTIME_CONTEXT>;
  /** User-defined context for callbacks, excluded from telemetry by default. */
  runtimeContext?: RUNTIME_CONTEXT;
  /** Called before the batch operation starts. */
  onStart?: Callback<
    Extract<BatchStartEvent<RUNTIME_CONTEXT>, { operationId: OPERATION }>
  >;
  /** Called when the operation succeeds, after streaming for result retrieval. */
  onEnd?: Callback<
    Extract<BatchEndEvent<RUNTIME_CONTEXT>, { operationId: OPERATION }>
  >;
  abortSignal?: AbortSignal;
  headers?: Record<string, string | undefined>;
  timeout?: number | { totalMs?: number };
};

/**
 * Options for starting a batch.
 */
export type StartBatchOptions<
  TOOLS extends ToolSet = ToolSet,
  PROVIDER extends BatchProvider = BatchProvider,
  RUNTIME_CONTEXT extends Context = Context,
> = {
  /**
   * Provider used to process the batch. Defaults to the global provider, or
   * the Vercel AI Gateway when no global provider is configured.
   */
  provider?: PROVIDER;
  requests: ReadonlyArray<BatchRequest<InferBatchModelIds<PROVIDER>, TOOLS>>;

  providerOptions?: ProviderOptions;

  /**
   * Specification for structured data in the text responses. Its response
   * format is sent with every text request in the batch; image requests
   * ignore it.
   *
   * Pass the same specification to `getBatchResults` as `output` to parse and
   * validate each result.
   */
  output?: Output;

  /**
   * URL that the provider should notify when the batch reaches a terminal
   * state. Providers that do not support completion webhooks return an
   * unsupported warning.
   */
  webhookUrl?: string;
} & BatchCallOptions<'ai.startBatch', RUNTIME_CONTEXT>;

/**
 * The acknowledged batch and warnings produced while starting it.
 */
export type StartBatchResult = Batch & {
  readonly warnings: BatchV4StartResult['warnings'];
};

/**
 * Options for requesting cancellation of a batch.
 */
export type CancelBatchOptions<RUNTIME_CONTEXT extends Context = Context> = {
  provider?: BatchProvider;
  batch: BatchReference;
  providerOptions?: ProviderOptions;
} & BatchCallOptions<'ai.cancelBatch', RUNTIME_CONTEXT>;

/**
 * Result of requesting cancellation of a batch.
 */
export type CancelBatchResult = {
  readonly providerMetadata?: ProviderMetadata;
};

/**
 * Options for listing batches.
 */
export type ListBatchesOptions<RUNTIME_CONTEXT extends Context = Context> = {
  provider?: BatchProvider;
  providerOptions?: ProviderOptions;
  limit?: number;
  cursor?: string;
  maxRetries?: number;
} & BatchCallOptions<'ai.listBatches', RUNTIME_CONTEXT>;

/**
 * One page of listed batches.
 */
export type ListBatchesResult = {
  readonly batches: Array<Batch>;
  readonly nextCursor?: string;
  readonly providerMetadata?: ProviderMetadata;
};

/**
 * Shared settings for retrieving status or results.
 */
type GetBatchOptions = {
  /**
   * Provider used to access the batch. Defaults to the global provider, or
   * the Vercel AI Gateway when no global provider is configured.
   */
  provider?: BatchProvider;
  batch: BatchReference;
  providerOptions?: ProviderOptions;
  maxRetries?: number;
};

/** Options for retrieving batch status. */
export type GetBatchStatusOptions<RUNTIME_CONTEXT extends Context = Context> =
  GetBatchOptions & BatchCallOptions<'ai.getBatchStatus', RUNTIME_CONTEXT>;

/**
 * Options for retrieving batch results.
 */
export type GetBatchResultsOptions<
  TOOLS extends ToolSet = ToolSet,
  OUTPUT extends Output | undefined = undefined,
  RUNTIME_CONTEXT extends Context = Context,
> = GetBatchOptions &
  BatchCallOptions<'ai.getBatchResults', RUNTIME_CONTEXT> & {
    /**
     * Definitions for client tools that were provided to `startBatch` requests.
     *
     * The definitions are used only to validate and normalize returned tool
     * calls. Their `execute` functions are never invoked.
     */
    tools?: TOOLS;

    /**
     * The output specification that was provided to `startBatch` requests.
     *
     * When provided, the text of each successful item is parsed and validated
     * with it. The item then has either `output` or `outputError`.
     */
    output?: OUTPUT;
  };

/**
 * A normalized result for a successful text batch item.
 */
export type TextBatchGenerationResult<TOOLS extends ToolSet = ToolSet> = {
  /** Ordered normalized content, including citations, sources, and tool data. */
  readonly content: Array<ContentPart<TOOLS>>;
  readonly text: string;
  readonly finishReason: FinishReason;
  readonly rawFinishReason?: string;
  readonly usage: LanguageModelUsage;
  readonly response?: {
    readonly id?: string;
    readonly timestamp?: string;
    readonly modelId?: string;
  };
  readonly providerMetadata?: ProviderMetadata;
};

/**
 * The parsed output of a successful text batch item, or the reason it could
 * not be produced. Only present when `output` is passed to `getBatchResults`.
 *
 * A parsing failure does not fail the item: `text`, `usage` and the other
 * generation results remain available.
 */
export type TextBatchOutputResult<OUTPUT extends Output | undefined> =
  OUTPUT extends Output
    ?
        | {
            readonly output: InferCompleteOutput<OUTPUT>;
            readonly outputError?: undefined;
          }
        | {
            readonly output?: undefined;
            /**
             * Why no output is available, e.g. the text was not valid JSON,
             * did not match the schema, or the item did not finish with a
             * complete response.
             */
            readonly outputError: BatchError;
          }
    : unknown;

/**
 * A complete terminal result for one request in a text batch.
 */
export type TextBatchItemResult<
  TOOLS extends ToolSet = ToolSet,
  OUTPUT extends Output | undefined = undefined,
> = {
  readonly type: 'text';
} & (
  | (TextBatchGenerationResult<TOOLS> &
      TextBatchOutputResult<OUTPUT> & {
        readonly id: string;
        readonly status: 'succeeded';
      })
  | {
      readonly id: string;
      readonly status: 'failed';
      readonly error: BatchError;
      readonly providerMetadata?: ProviderMetadata;
    }
  | {
      readonly id: string;
      readonly status: 'cancelled' | 'expired';
      readonly error?: BatchError;
      readonly providerMetadata?: ProviderMetadata;
    }
);

/**
 * A normalized result for a successful image batch item.
 */
export type ImageBatchGenerationResult = {
  readonly images: Array<GeneratedFile>;
  readonly warnings: Array<Warning>;
  readonly response: ImageModelResponseMetadata;
  readonly providerMetadata?: ImageModelV4ProviderMetadata;
  readonly usage?: ImageModelUsage;
};

/**
 * A complete terminal result for one request in an image batch.
 */
export type ImageBatchItemResult = { readonly type: 'image' } & (
  | (ImageBatchGenerationResult & {
      readonly id: string;
      readonly status: 'succeeded';
    })
  | {
      readonly id: string;
      readonly status: 'failed';
      readonly error: BatchError;
      readonly providerMetadata?: ProviderMetadata;
    }
  | {
      readonly id: string;
      readonly status: 'cancelled' | 'expired';
      readonly error?: BatchError;
      readonly providerMetadata?: ProviderMetadata;
    }
);

/**
 * A complete terminal result for one request in a batch.
 */
export type BatchItemResult<
  TOOLS extends ToolSet = ToolSet,
  OUTPUT extends Output | undefined = undefined,
> = TextBatchItemResult<TOOLS, OUTPUT> | ImageBatchItemResult;
