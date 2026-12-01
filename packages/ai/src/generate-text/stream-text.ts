import {
  AISDKError,
  getErrorMessage,
  UnsupportedFunctionalityError,
  type LanguageModelV4,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import {
  asArray,
  createIdGenerator,
  delay,
  DelayedPromise,
  filterNullable,
  isAbortError,
  type Arrayable,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type IdGenerator,
  type InferToolSetContext,
  type ModelMessage,
  type ProviderOptions,
  type ToolApprovalResponse,
  type ToolContent,
  type ToolSet,
  type UserModelMessage,
} from '@ai-sdk/provider-utils';
import type { ServerResponse } from 'node:http';
import { NoOutputGeneratedError, ToolChoiceViolationError } from '../error';
import { createLogWarnings } from '../logger/create-log-warnings';
import type { LogWarningsFunction } from '../logger/log-warnings';
import { resolveLanguageModel } from '../model/resolve-model';
import { cloneModelMessages } from '../prompt/clone-model-message';
import { createToolModelOutput } from '../prompt/create-tool-model-output';
import type { LanguageModelCallOptions } from '../prompt/language-model-call-options';
import { prepareLanguageModelCallOptions } from '../prompt/prepare-language-model-call-options';
import { prepareToolChoice } from '../prompt/prepare-tool-choice';
import { prepareTools } from '../prompt/prepare-tools';
import type { Instructions, Prompt } from '../prompt/prompt';
import {
  getChunkTimeoutMs,
  getFirstChunkTimeoutMs,
  getStepTimeoutMs,
  getTotalTimeoutMs,
  type RequestOptions,
  type TimeoutConfiguration,
} from '../prompt/request-options';
import { standardizePrompt } from '../prompt/standardize-prompt';
import { wrapGatewayError } from '../prompt/wrap-gateway-error';
import type { TelemetryDispatcher } from '../telemetry/telemetry';
import type { TelemetryOptions } from '../telemetry/telemetry-options';
import { getGlobalTelemetryIntegrations } from '../telemetry/telemetry-registry';
import type { TracingChannelContext } from '../telemetry/tracing-channel-publisher';
import { createTextStreamResponse } from '../text-stream/create-text-stream-response';
import { pipeTextStreamToResponse } from '../text-stream/pipe-text-stream-to-response';
import { toTextStream } from '../text-stream/to-text-stream';
import type { LanguageModelRequestMetadata } from '../types';
import type {
  CallWarning,
  FinishReason,
  LanguageModel,
  ToolChoice,
} from '../types/language-model';
import type { Citation } from '../types/citation';
import type { ProviderMetadata } from '../types/provider-metadata';
import {
  addLanguageModelUsage,
  createNullLanguageModelUsage,
  type LanguageModelUsage,
} from '../types/usage';
import type { UIMessage } from '../ui';
import { createUIMessageStreamResponse } from '../ui-message-stream/create-ui-message-stream-response';
import { pipeUIMessageStreamToResponse } from '../ui-message-stream/pipe-ui-message-stream-to-response';
import { toUIMessageStream as toUIMessageStreamHelper } from '../ui-message-stream/to-ui-message-stream';
import type { InferUIMessageChunk } from '../ui-message-stream/ui-message-chunks';
import type { UIMessageStreamResponseInit } from '../ui-message-stream/ui-message-stream-response-init';
import {
  asAsyncIterableStream,
  createAsyncIterableStream,
  type AsyncIterableStream,
} from '../util/async-iterable-stream';
import type { Callback } from '../util/callback';
import { consumeStream } from '../util/consume-stream';
import { createIdMap } from '../util/create-id-map';
import { createStitchableStream } from '../util/create-stitchable-stream';
import type { DownloadFunction } from '../util/download/download-function';
import { getOwn } from '../util/get-own';
import { mergeAbortSignals } from '../util/merge-abort-signals';
import { mergeObjects } from '../util/merge-objects';
import { notify } from '../util/notify';
import { now as originalNow } from '../util/now';
import { prepareRetries } from '../util/prepare-retries';
import { getRetryDelayInMs } from '../util/retry-with-exponential-backoff';
import { setAbortTimeout } from '../util/set-abort-timeout';
import type { ActiveTools } from './active-tools';
import { collectToolApprovals } from './collect-tool-approvals';
import type { ContentPart } from './content-part';
import {
  executeToolsFromStream,
  type ExecuteToolsStreamPart,
} from './execute-tools-from-stream';
import { isOutputChunk } from './is-output-chunk';
import { createToolSearchState } from '../tool-search/prepare-tool-search';
import { executeToolCall } from './execute-tool-call';
import {
  filterActiveTools,
  type ActiveToolSubset,
} from './filter-active-tools';
import type {
  GenerateTextAbortEvent,
  GenerateTextEndEvent,
  GenerateTextOnStartCallback,
  GenerateTextOnStepEndCallback,
  GenerateTextOnStepErrorCallback,
  GenerateTextOnStepFinishCallback,
  GenerateTextOnStepStartCallback,
  GenerateTextStepStartEvent,
} from './generate-text-events';
import { invokeToolCallbacksFromStream } from './invoke-tool-callbacks-from-stream';
import type {
  OnLanguageModelCallEndCallback,
  OnLanguageModelCallStartCallback,
} from './language-model-events';
import { text, type Output } from './output';
import { createArrayStreamParser } from '../util/array-output-stream';
import {
  createSingleConsumerStreamTextResult,
  type StreamTextSingleConsumerResult,
} from './stream-text-single-consumer-result';
import type {
  InferCompleteOutput,
  InferElementOutput,
  InferPartialOutput,
} from './output-utils';
import type { PrepareStepFunction } from './prepare-step';
import {
  applyRetryOverrides,
  evaluatePrepareRetry,
  waitForRetryDelay,
  type PrepareRetryFunction,
  type RetryAttempt,
  type StepAttemptState,
} from './prepare-retry';
import { prepareStepCallSettings } from './prepare-step-call-settings';
import { convertToReasoningOutputs } from './reasoning-output';
import type { ResponseMessage } from './response-message';
import { createRestrictedTelemetryDispatcher } from './restricted-telemetry-dispatcher';
import {
  DefaultStepResult,
  type StepResult,
  type StepResultPerformance,
} from './step-result';
import {
  startSteeringRun,
  type Steering,
  type SteeringNotDeliveredReason,
  type SteeringRun,
} from './steering';
import {
  getModelStoppedBy,
  getPendingToolCallStoppedBy,
  type StoppedBy,
} from './stopped-by';
import {
  isStepCount,
  isStopConditionMet,
  type StopCondition,
} from './stop-condition';
import {
  streamLanguageModelCall,
  type LanguageModelStreamPart,
} from './stream-language-model-call';
import {
  createStreamRetryAttemptBoundaryPart,
  isStreamRetryAttemptBoundaryPart,
  type StreamRetryAttemptBoundaryPart,
} from './stream-retry-attempt-boundary';
import type {
  ConsumeStreamOptions,
  StreamTextResult,
  TextStreamPart,
  UIMessageStreamOptions,
} from './stream-text-result';
import { toResponseMessages } from './to-response-messages';
import type { ToolApprovalConfiguration } from './tool-approval-configuration';
import {
  appendToolCallerMessages,
  prepareToolsForToolCallers,
  resolveToolCallerConfiguration,
  type Experimental_ToolCallers,
} from './tool-caller-configuration';
import type { TypedToolCall } from './tool-call';
import type { ToolCallRepairFunction } from './tool-call-repair-function';
import type {
  OnToolExecutionEndCallback,
  OnToolExecutionStartCallback,
} from './tool-execution-events';
import type { ToolInputRefinement } from './tool-input-refinement';
import type { ToolOrder } from './tool-order';
import type { ToolOutput } from './tool-output';
import type { StaticToolOutputDenied } from './tool-output-denied';
import type { ToolsContextParameter } from './tools-context-parameter';
import { validateApprovedToolApprovals } from './validate-tool-approvals';
import {
  mapWithConcurrency,
  prepareToolCallConcurrency,
} from './tool-call-concurrency';

/** Internal policy, fixed before the model request starts. */
type StreamTextRetention = {
  /** Keep a replay branch for independently consumed stream projections. */
  replay: boolean;
  /** Collect complete content for results, callbacks, or subsequent steps. */
  collectContent: boolean;
};

const originalGenerateId = createIdGenerator({
  prefix: 'aitxt',
  size: 24,
});

const originalGenerateCallId = createIdGenerator({
  prefix: 'call',
  size: 24,
});

export type StreamTextInclude = {
  /**
   * Whether to retain the request body in step results.
   * The request body can be large when sending images or files.
   *
   * @default false
   */
  requestBody?: boolean;

  /**
   * Whether to retain the request messages in step results.
   * The request messages can be large when sending images or files.
   *
   * @default false
   */
  requestMessages?: boolean;

  /**
   * Whether to include raw chunks from the provider in the stream.
   *
   * When enabled, you will receive raw chunks with type 'raw' that contain
   * the unprocessed data from the provider.
   *
   * This allows access to cutting-edge provider features not yet wrapped by
   * the AI SDK.
   *
   * @default false
   */
  rawChunks?: boolean;
};

/**
 * A transformation that is applied to the stream.
 *
 * @param stopStream - A function that stops the source stream.
 * @param tools - The tools that are accessible to and can be called by the model. The model needs to support calling tools.
 */
export type StreamTextTransform<TOOLS extends ToolSet> = (options: {
  tools: TOOLS; // for type inference
  stopStream: () => void;
}) => TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>>;

/** A result that requests recovery from a streamed provider error. */
export type StreamTextOnErrorResult = { retry: true };

/**
 * Existing observer callback that is set using the `onError` option.
 *
 * @param event - The event that is passed to the callback.
 */
export type StreamTextOnErrorCallback = Callback<{ error: unknown }>;

/**
 * Retry-capable callback that is set using the `onError` option.
 *
 * @param event - The event that is passed to the callback.
 */
export type StreamTextOnErrorRetryCallback = (event: {
  error: unknown;
}) =>
  | PromiseLike<void | StreamTextOnErrorResult>
  | void
  | StreamTextOnErrorResult;

type StreamTextOnErrorHandler = (event: { error: unknown }) => void;

/**
 * Callback that is set using the `onChunk` option.
 *
 * @param event - The event that is passed to the callback.
 */
export type StreamTextOnChunkCallback<TOOLS extends ToolSet> = (event: {
  chunk: TextStreamPart<TOOLS>;
}) => PromiseLike<void> | void;

export type StreamTextEndEvent<
  TOOLS extends ToolSet = ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output,
> = GenerateTextEndEvent<TOOLS, RUNTIME_CONTEXT> & {
  /**
   * The parsed output when an output setting was provided and parsing
   * succeeded.
   */
  readonly output?: InferCompleteOutput<OUTPUT>;
};

export type StreamTextOnEndCallback<
  TOOLS extends ToolSet = ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output,
> = Callback<StreamTextEndEvent<TOOLS, RUNTIME_CONTEXT, OUTPUT>>;

/**
 * Callback that is set using the `onAbort` option.
 *
 * @param event - The event that is passed to the callback.
 */
export type StreamTextOnAbortCallback<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
> = Callback<GenerateTextAbortEvent<TOOLS, RUNTIME_CONTEXT>>;

type StreamTextOptions<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> = Parameters<typeof streamTextInternal<TOOLS, RUNTIME_CONTEXT, OUTPUT>>[0];

/**
 * Generate a text and call tools for a given prompt using a language model.
 *
 * This function streams the output. If you do not want to stream the output, use `generateText` instead.
 *
 * @param model - The language model to use.
 * @param tools - Tools that are accessible to and can be called by the model. The model needs to support calling tools.
 * @param toolOrder - Controls the order in which tools are sent to the provider. Tools not listed are appended alphabetically.
 * @param toolCallConcurrency - Maximum number of tool calls that may execute concurrently within a step. Set to 1 for sequential execution. Default: unlimited.
 *
 * @param system - A system message that will be part of the prompt.
 * @param prompt - A simple text prompt. You can either use `prompt` or `messages` but not both.
 * @param messages - A list of messages. You can either use `prompt` or `messages` but not both.
 * @param allowSystemInMessages - Whether system messages are allowed in the `prompt` or `messages` fields. Default: false.
 *
 * @param maxOutputTokens - Maximum number of tokens to generate.
 * @param temperature - Temperature setting.
 * The value is passed through to the provider. The range depends on the provider and model.
 * It is recommended to set either `temperature` or `topP`, but not both.
 * @param topP - Nucleus sampling.
 * The value is passed through to the provider. The range depends on the provider and model.
 * It is recommended to set either `temperature` or `topP`, but not both.
 * @param topK - Only sample from the top K options for each subsequent token.
 * Used to remove "long tail" low probability responses.
 * Recommended for advanced use cases only. You usually only need to use temperature.
 * @param presencePenalty - Presence penalty setting.
 * It affects the likelihood of the model to repeat information that is already in the prompt.
 * The value is passed through to the provider. The range depends on the provider and model.
 * @param frequencyPenalty - Frequency penalty setting.
 * It affects the likelihood of the model to repeatedly use the same words or phrases.
 * The value is passed through to the provider. The range depends on the provider and model.
 * @param stopSequences - Stop sequences.
 * If set, the model will stop generating text when one of the stop sequences is generated.
 * @param seed - The seed (integer) to use for random sampling.
 * If set and supported by the model, calls will generate deterministic results.
 *
 * @param maxRetries - Maximum number of retries. Set to 0 to disable retries, or Infinity when using `prepareRetry`. Default: 2.
 * @param prepareRetry - Optional function that controls retries of a step after an attempt fails.
 * @param streamRetries - Maximum number of retries for provider errors received after streaming starts. Set to 0 to disable automatic stream retries while allowing `onError` to request retries. Omit to disable all stream retry behavior. Default: 0.
 * @param abortSignal - An optional abort signal that can be used to cancel the call.
 * @param timeout - An optional timeout in milliseconds. The call will be aborted if it takes longer than the specified timeout.
 * @param headers - Additional HTTP headers to be sent with the request. Only applicable for HTTP-based providers.
 *
 * @param experimental_sandbox - The sandbox environment that is passed through to tool execution.
 * @param experimental_steering - A steering object that adds user messages to the generation at the next step boundary.
 * @param runtimeContext - User-defined runtime context that flows through the entire generation lifecycle.
 * @param experimental_refineToolInput - Optional mapping of tool names to functions that refine parsed tool inputs before tools are executed and before outputs, callbacks, and telemetry are recorded.
 *
 * @param onChunk - Callback that is called for each chunk of the stream. The stream processing will pause until the callback promise is resolved.
 * @param onError - Callback that is called when an error occurs during streaming. You can use it to log errors.
 * @param onStart - Callback invoked when generation begins, before any LLM calls.
 * @param experimental_onStart - Deprecated alias for `onStart`.
 * @param onStepStart - Callback invoked when each step begins, before the provider is called.
 * @param experimental_onStepStart - Deprecated alias for `onStepStart`.
 * @param onLanguageModelCallStart - Callback invoked immediately before each provider model call begins.
 * @param experimental_onLanguageModelCallStart - Deprecated alias for `onLanguageModelCallStart`.
 * @param onLanguageModelCallEnd - Callback invoked after each provider model call response is normalized and parsed.
 * @param experimental_onLanguageModelCallEnd - Deprecated alias for `onLanguageModelCallEnd`.
 * @param onToolExecutionStart - Callback invoked before each tool execution begins.
 * @param experimental_onToolCallStart - Deprecated alias for `onToolExecutionStart`.
 * @param onToolExecutionEnd - Callback invoked after each tool execution completes.
 * @param experimental_onToolCallFinish - Deprecated alias for `onToolExecutionEnd`.
 * @param onStepEnd - Callback that is called when each step (LLM call) ends, including intermediate steps.
 * @param onStepError - Callback that is called when a step that started fails before it produces a step result, i.e. when the provider call throws or rejects, or when the model stream ends without output. A provider `error` chunk still ends the step with `onStepEnd`, and an abort or timeout ends it with `onAbort`.
 * @param onStepFinish - Deprecated alias for `onStepEnd`.
 * @param onWarning - Callback that receives the warnings of the call instead of the global warning logger.
 * @param onEnd - Callback that is called when all steps are finished and the response is complete.
 * @param onFinish - Deprecated alias for `onEnd`.
 *
 * @returns
 * A result object for accessing different stream types and additional information.
 */
export function streamText<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output<string, string, never>,
>(
  options: StreamTextOptions<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
): StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  return startStreamText<TOOLS, RUNTIME_CONTEXT, OUTPUT>(options);
}

/**
 * Stream text with a single consumer, without replay or final-content getters.
 * Accepts the same options as streamText and uses the same execution engine.
 */
export function streamTextLowMemory<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output<string, string, never>,
>(
  options: StreamTextOptions<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
): StreamTextSingleConsumerResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  const telemetry = options.telemetry ?? options.experimental_telemetry;
  const integrations =
    telemetry?.integrations != null
      ? asArray(telemetry.integrations)
      : getGlobalTelemetryIntegrations();

  // Decide before execution so getter access cannot change collection.
  const collectContent =
    (options.tools != null && Object.keys(options.tools).length > 0) ||
    options.toolChoice != null ||
    options.output != null ||
    options.prepareStep != null ||
    options.stopWhen != null ||
    options.onEnd != null ||
    options.onFinish != null ||
    options.onStepEnd != null ||
    options.onStepFinish != null ||
    options.onAbort != null ||
    options.onLanguageModelCallEnd != null ||
    options.experimental_onLanguageModelCallEnd != null ||
    (telemetry?.isEnabled !== false && integrations.length > 0);

  return createSingleConsumerStreamTextResult(
    startStreamText<TOOLS, RUNTIME_CONTEXT, OUTPUT>({
      ...options,
      _internal: {
        ...options._internal,
        retention: { replay: false, collectContent },
      },
    }),
  );
}

function startStreamText<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>(
  options: StreamTextOptions<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
): StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  const steeringRun = startSteeringRun(options.experimental_steering);

  try {
    return streamTextInternal<TOOLS, RUNTIME_CONTEXT, OUTPUT>(
      options,
      steeringRun,
    );
  } catch (error) {
    // the call can fail before the stream starts, e.g. for invalid settings:
    steeringRun?.end('error');
    throw error;
  }
}

function streamTextInternal<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
  OUTPUT extends Output = Output<string, string, never>,
>(
  {
    model,
    tools,
    toolChoice,
    instructions,
    system,
    prompt,
    messages,
    allowSystemInMessages,
    maxRetries,
    streamRetries,
    abortSignal,
    timeout,
    headers,
    stopWhen = isStepCount(1),
    experimental_sandbox: sandbox,
    output,
    toolApproval,
    experimental_toolCallers,
    experimental_toolApprovalSecret,
    experimental_telemetry,
    telemetry = experimental_telemetry,
    prepareStep,
    prepareRetry,
    providerOptions,
    activeTools,
    toolOrder,
    toolCallConcurrency,
    experimental_repairToolCall,
    repairToolCall = experimental_repairToolCall,
    experimental_refineToolInput: refineToolInput,
    experimental_transform: transform,
    experimental_download: download,
    includeRawChunks,
    onChunk,
    onError: onErrorArg,
    onFinish,
    onEnd = onFinish,
    onAbort,
    onStepEnd,
    onStepError,
    onStepFinish,
    onWarning,
    onStart,
    experimental_onStart,
    onStepStart,
    experimental_onStepStart,
    onLanguageModelCallStart,
    experimental_onLanguageModelCallStart,
    onLanguageModelCallEnd,
    experimental_onLanguageModelCallEnd,
    onToolExecutionStart,
    onToolExecutionEnd,
    experimental_onToolCallStart,
    experimental_onToolCallFinish,
    runtimeContext = {} as RUNTIME_CONTEXT,
    toolsContext = {} as InferToolSetContext<TOOLS>,
    experimental_include,
    include = experimental_include,
    _internal: {
      now = originalNow,
      generateId = originalGenerateId,
      generateCallId = originalGenerateCallId,
      retention = { replay: true, collectContent: true },
    } = {},
    ...settings
  }: LanguageModelCallOptions &
    RequestOptions<TOOLS> &
    Prompt &
    ToolsContextParameter<TOOLS> & {
      /**
       * The language model to use.
       */
      model: LanguageModel;

      /**
       * The tool choice strategy. Default: 'auto'.
       */
      toolChoice?: ToolChoice<TOOLS>;

      /**
       * Condition for stopping the generation when there are tool results in the last step.
       * When the condition is an array, any of the conditions can be met to stop the generation.
       *
       * @default isStepCount(1)
       */
      stopWhen?: Arrayable<StopCondition<NoInfer<TOOLS>, RUNTIME_CONTEXT>>;

      /**
       * Optional telemetry configuration.
       */
      telemetry?: TelemetryOptions<RUNTIME_CONTEXT, NoInfer<TOOLS>>;

      /**
       * Optional telemetry configuration.
       *
       * @deprecated Use `telemetry` instead. This alias will be removed in a future major release.
       */
      experimental_telemetry?: TelemetryOptions<
        RUNTIME_CONTEXT,
        NoInfer<TOOLS>
      >;

      /**
       * Additional provider-specific options. They are passed through
       * to the provider from the AI SDK and enable provider-specific
       * functionality that can be fully encapsulated in the provider.
       */
      providerOptions?: ProviderOptions;

      /**
       * The sandbox environment that is passed through to tool execution.
       */
      experimental_sandbox?: SandboxSession;

      /**
       * A steering object created with `experimental_createSteering()`.
       * Messages sent with it are added to the generation at the next step
       * boundary.
       */
      experimental_steering?: Steering;

      /**
       * Runtime context. Treat runtime context as immutable.
       * If you need to mutate runtime context, update it in `prepareStep`.
       */
      runtimeContext?: RUNTIME_CONTEXT;

      /**
       * Limits the tools that are available for the model to call without
       * changing the tool call and result types in the result.
       */
      activeTools?: ActiveTools<NoInfer<TOOLS>>;

      /**
       * Controls the order in which tools are sent to the provider.
       *
       * The list can be partial. Tools not listed in `toolOrder` are sent after
       * the listed tools, sorted alphabetically. This can improve provider-side
       * caching by keeping tool definitions in a stable order.
       */
      toolOrder?: ToolOrder<NoInfer<TOOLS>>;

      /**
       * Maximum number of tool calls that may execute concurrently within a step.
       *
       * Set to `1` to execute tool calls sequentially in the order they were
       * generated. By default, all tool calls execute concurrently.
       */
      toolCallConcurrency?: number;

      /**
       * Optional specification for parsing structured outputs from the LLM response.
       */
      output?: OUTPUT;

      /**
       * Optional tool approval configuration.
       *
       * This configuration takes precedence over tool-defined approval settings.
       */
      toolApproval?: ToolApprovalConfiguration<TOOLS, RUNTIME_CONTEXT>;

      /**
       * Configures which caller tools may invoke each tool.
       */
      experimental_toolCallers?: Experimental_ToolCallers<NoInfer<TOOLS>>;

      /**
       * Secret for HMAC-signing tool approval requests. When set, the server
       * signs approval requests at issuance and verifies the signature when
       * the approval is replayed, preventing client-forged approvals.
       * Approval requests for automatically denied tool calls are not signed.
       */
      experimental_toolApprovalSecret?: string | Uint8Array;

      /**
       * Optional function that you can use to provide different settings for a step.
       *
       * @param options - The options for the step.
       * @param options.steps - The steps that have been executed so far.
       * @param options.stepNumber - The number of the step that is being executed.
       * @param options.model - The model that is being used.
       *
       * @returns An object that contains the settings for the step.
       * If you return undefined (or for undefined settings), the settings from the outer level will be used.
       */
      prepareStep?: PrepareStepFunction<NoInfer<TOOLS>, RUNTIME_CONTEXT>;

      /**
       * Optional function that controls retries of a step after an attempt fails.
       */
      prepareRetry?: PrepareRetryFunction<NoInfer<TOOLS>, RUNTIME_CONTEXT>;

      /**
       * A function that attempts to repair a tool call that failed to parse.
       */
      repairToolCall?: ToolCallRepairFunction<TOOLS>;

      /**
       * A function that attempts to repair a tool call that failed to parse.
       *
       * @deprecated Use `repairToolCall` instead.
       */
      experimental_repairToolCall?: ToolCallRepairFunction<TOOLS>;

      /**
       * Optional mapping of tool names to functions that refine parsed tool inputs.
       *
       * The refined input must have the same type shape as the tool input. Refined
       * inputs are used for tool execution, stream parts, callbacks, and telemetry.
       */
      experimental_refineToolInput?: ToolInputRefinement<NoInfer<TOOLS>>;

      /**
       * Optional stream transformations.
       * They are applied in the order they are provided.
       * The stream transformations must maintain the stream structure for streamText to work correctly.
       */
      experimental_transform?: Arrayable<StreamTextTransform<TOOLS>>;

      /**
       * Custom download function to use for URLs in the prompt and for
       * generated file URLs returned by the model.
       *
       * By default, prompt files are downloaded if the model does not support
       * the URL for the given media type. Generated file URLs are always
       * downloaded; returning `null` for them is an error.
       */
      experimental_download?: DownloadFunction | undefined;

      /**
       * Whether to include raw chunks from the provider in the stream.
       * When enabled, you will receive raw chunks with type 'raw' that contain the unprocessed data from the provider.
       * This allows access to cutting-edge provider features not yet wrapped by the AI SDK.
       * Defaults to false.
       *
       * @deprecated Use `include.rawChunks` instead.
       */
      includeRawChunks?: boolean;

      /**
       * Callback that is called for each chunk of the stream.
       * The stream processing will pause until the callback promise is resolved.
       */
      onChunk?: StreamTextOnChunkCallback<TOOLS>;

      /**
       * Callback that is invoked when an error occurs during streaming.
       * You can use it to log errors.
       * Return `{ retry: true }` to retry the current model step after a provider
       * error is received from the response stream when `streamRetries` is
       * explicitly configured.
       * The stream processing will pause until the callback promise is resolved.
       */
      onError?:
        | StreamTextOnErrorCallback
        | StreamTextOnErrorRetryCallback
        | StreamTextOnErrorHandler;

      /**
       * Maximum number of automatic retries for provider errors received after
       * response streaming has started. Each retry reruns only the current model
       * step. Completed earlier steps and their tool results are preserved.
       *
       * Partial output from a failed attempt that was already emitted cannot be
       * retracted and remains in consumer-facing streams. It is excluded from
       * the recovered step result, structured output parsing, response messages,
       * and subsequent model steps.
       *
       * Set to `0` to disable automatic retries while allowing `onError` to
       * request one retry. When automatic retries are configured, `onError` can
       * request at most one additional retry after they are exhausted. Omit this
       * option to disable all stream retry behavior and preserve incremental tool
       * streaming for existing `onError` observers.
       *
       * @default 0 (stream retry behavior disabled when omitted)
       */
      streamRetries?: number;

      /**
       * Callback that is called when the LLM response and all request tool executions
       * (for tools that have an `execute` function) are finished.
       *
       * The usage is the combined usage of all steps.
       */
      onEnd?: StreamTextOnEndCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      /**
       * Callback that is called when the LLM response and all request tool executions
       * (for tools that have an `execute` function) are finished.
       *
       * The usage is the combined usage of all steps.
       *
       * @deprecated Use `onEnd` instead.
       */
      onFinish?: StreamTextOnEndCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      onAbort?: StreamTextOnAbortCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>
      >;

      /**
       * Callback that is called when each step (LLM call) ends, including intermediate steps.
       */
      onStepEnd?: GenerateTextOnStepEndCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>
      >;

      /**
       * Callback that is called when a step that started fails before it
       * produces a step result. `onStepEnd` is not called for such a step.
       */
      onStepError?: GenerateTextOnStepErrorCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      /**
       * Callback that receives the warnings of the call, e.g. unsupported
       * settings or deprecated prompt parts. When it is set, the warnings are
       * not sent to the global warning logger (`AI_SDK_LOG_WARNINGS`).
       */
      onWarning?: LogWarningsFunction;

      /**
       * Callback that is called when each step (LLM call) ends, including intermediate steps.
       *
       * @deprecated Use `onStepEnd` instead.
       */
      onStepFinish?: GenerateTextOnStepFinishCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>
      >;

      /**
       * Callback that is called when the streamText operation begins,
       * before any LLM calls are made.
       */
      onStart?: GenerateTextOnStartCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      /**
       * Callback that is called when the streamText operation begins,
       * before any LLM calls are made.
       *
       * @deprecated Use `onStart` instead.
       */
      experimental_onStart?: GenerateTextOnStartCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      /**
       * Callback that is called when a step (LLM call) begins,
       * before the provider is called.
       */
      onStepStart?: GenerateTextOnStepStartCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      /**
       * Callback that is called when a step (LLM call) begins,
       * before the provider is called.
       *
       * @deprecated Use `onStepStart` instead.
       */
      experimental_onStepStart?: GenerateTextOnStepStartCallback<
        NoInfer<TOOLS>,
        NoInfer<RUNTIME_CONTEXT>,
        NoInfer<OUTPUT>
      >;

      /**
       * Callback that is called immediately before the provider model call begins.
       */
      onLanguageModelCallStart?: OnLanguageModelCallStartCallback;

      /**
       * Callback that is called immediately before the provider model call begins.
       *
       * @deprecated Use `onLanguageModelCallStart` instead.
       */
      experimental_onLanguageModelCallStart?: OnLanguageModelCallStartCallback;

      /**
       * Callback that is called after the model response has been normalized and parsed,
       * but before any client-side tool execution begins.
       */
      onLanguageModelCallEnd?: OnLanguageModelCallEndCallback<NoInfer<TOOLS>>;

      /**
       * Callback that is called after the model response has been normalized and parsed,
       * but before any client-side tool execution begins.
       *
       * @deprecated Use `onLanguageModelCallEnd` instead.
       */
      experimental_onLanguageModelCallEnd?: OnLanguageModelCallEndCallback<
        NoInfer<TOOLS>
      >;

      /**
       * Callback that is called right before a tool's execute function runs.
       */
      onToolExecutionStart?: OnToolExecutionStartCallback<NoInfer<TOOLS>>;

      /**
       * Callback that is called right before a tool's execute function runs.
       *
       * @deprecated Use `onToolExecutionStart` instead.
       */
      experimental_onToolCallStart?: OnToolExecutionStartCallback<
        NoInfer<TOOLS>
      >;

      /**
       * Callback that is called right after a tool's execute function completes (or errors).
       */
      onToolExecutionEnd?: OnToolExecutionEndCallback<NoInfer<TOOLS>>;

      /**
       * Callback that is called right after a tool's execute function completes (or errors).
       *
       * @deprecated Use `onToolExecutionEnd` instead.
       */
      experimental_onToolCallFinish?: OnToolExecutionEndCallback<
        NoInfer<TOOLS>
      >;

      /**
       * Settings for controlling what data is included in step results.
       * Disabling inclusion can help reduce memory usage when processing
       * large payloads like images.
       *
       * By default, request bodies and request messages are excluded.
       */
      include?: StreamTextInclude;

      /**
       * Settings for controlling what data is included in step results.
       *
       * @deprecated Use `include` instead.
       */
      experimental_include?: StreamTextInclude;

      /**
       * Internal. For test use only. May change without notice.
       */
      _internal?: {
        now?: () => number;
        generateId?: IdGenerator;
        generateCallId?: IdGenerator;
        /** Internal policy used by the streaming-only facade. */
        retention?: StreamTextRetention;
      };
    },
  steeringRun: SteeringRun | undefined,
): StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  const resolvedToolCallConcurrency =
    prepareToolCallConcurrency(toolCallConcurrency);
  const totalTimeoutMs = getTotalTimeoutMs(timeout);
  const stepTimeoutMs = getStepTimeoutMs(timeout);
  const firstChunkTimeoutMs = getFirstChunkTimeoutMs(timeout);
  const chunkTimeoutMs = getChunkTimeoutMs(timeout);
  const stepAbortController =
    stepTimeoutMs != null ? new AbortController() : undefined;
  const firstChunkAbortController =
    firstChunkTimeoutMs != null ? new AbortController() : undefined;
  const chunkAbortController =
    chunkTimeoutMs != null ? new AbortController() : undefined;
  const onError: StreamTextOnErrorHandler =
    onErrorArg ??
    (({ error }) => {
      console.error(error);
    });
  const resolvedOnStart = onStart ?? experimental_onStart;
  const resolvedOnStepStart = onStepStart ?? experimental_onStepStart;
  const resolvedOnLanguageModelCallStart =
    onLanguageModelCallStart ?? experimental_onLanguageModelCallStart;
  const resolvedOnLanguageModelCallEnd =
    onLanguageModelCallEnd ?? experimental_onLanguageModelCallEnd;
  const resolvedOnToolExecutionStart =
    onToolExecutionStart ?? experimental_onToolCallStart;
  const resolvedOnToolExecutionEnd =
    onToolExecutionEnd ?? experimental_onToolCallFinish;
  const resolvedOnStepEnd = onStepEnd ?? onStepFinish;
  return new DefaultStreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>({
    retention,
    model: resolveLanguageModel(model, onWarning),
    telemetry,
    headers,
    settings,
    maxRetries,
    streamRetries,
    abortSignal: mergeAbortSignals(
      abortSignal,
      totalTimeoutMs,
      stepAbortController?.signal,
      firstChunkAbortController?.signal,
      chunkAbortController?.signal,
    ),
    stepTimeoutMs,
    stepAbortController,
    firstChunkTimeoutMs,
    firstChunkAbortController,
    chunkTimeoutMs,
    chunkAbortController,
    instructions,
    system,
    prompt,
    messages,
    allowSystemInMessages,
    experimental_sandbox: sandbox,
    steeringRun,
    tools,
    toolsContext,
    runtimeContext,
    toolChoice,
    transforms: asArray(transform),
    activeTools,
    toolOrder,
    toolCallConcurrency: resolvedToolCallConcurrency,
    repairToolCall,
    refineToolInput,
    stopConditions: asArray(stopWhen),
    output,
    toolApproval,
    experimental_toolCallers,
    experimental_toolApprovalSecret,
    providerOptions,
    prepareStep,
    prepareRetry,
    timeout,
    onChunk,
    onError,
    canRetryStreamViaOnError: streamRetries !== undefined && onErrorArg != null,
    onEnd,
    onAbort,
    onStepFinish: resolvedOnStepEnd,
    onStepError,
    onWarning,
    onStart: resolvedOnStart,
    onStepStart: resolvedOnStepStart,
    onLanguageModelCallStart: resolvedOnLanguageModelCallStart,
    onLanguageModelCallEnd: resolvedOnLanguageModelCallEnd,
    onToolExecutionStart: resolvedOnToolExecutionStart,
    onToolExecutionEnd: resolvedOnToolExecutionEnd,
    now,
    generateId,
    generateCallId,
    download,

    // assign default values to include:
    include: {
      requestBody: include?.requestBody ?? false,
      requestMessages: include?.requestMessages ?? false,
      rawChunks: include?.rawChunks ?? includeRawChunks ?? false,
    },
  });
}

export type EnrichedStreamPart<TOOLS extends ToolSet, PARTIAL_OUTPUT> = {
  part: TextStreamPart<TOOLS>;
  partialOutput: PARTIAL_OUTPUT | undefined;
};

type StreamRetryBoundaryMetadata = {
  request: LanguageModelRequestMetadata;
  warnings: Array<CallWarning>;
  model?: LanguageModelV4;
  messages?: Array<ModelMessage>;
};

const streamRetryBoundarySymbol = Symbol('streamRetryBoundary');

type StreamRetryBoundaryPart = {
  [streamRetryBoundarySymbol]: StreamRetryBoundaryMetadata;
};

type InternalTextStreamPart<TOOLS extends ToolSet> =
  | TextStreamPart<TOOLS>
  | StreamRetryBoundaryPart;

type InternalEnrichedStreamPart<TOOLS extends ToolSet, PARTIAL_OUTPUT> =
  | EnrichedStreamPart<TOOLS, PARTIAL_OUTPUT>
  | StreamRetryBoundaryPart;

function isStreamRetryBoundaryPart(
  part: object,
): part is StreamRetryBoundaryPart {
  return streamRetryBoundarySymbol in part;
}

async function markPromiseAsHandled<T>(promise: Promise<T>): Promise<void> {
  try {
    await promise;
  } catch {}
}

function createOutputTransformStream<
  TOOLS extends ToolSet,
  OUTPUT extends Output,
>(
  output: OUTPUT,
  collectOutput = true,
): TransformStream<
  InternalTextStreamPart<TOOLS>,
  InternalEnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>
> {
  let firstTextChunkId: string | undefined = undefined;
  let text = '';
  let textChunk = '';
  let textProviderMetadata: ProviderMetadata | undefined = undefined;
  let arrayStreamParser = createArrayStreamParser(output);
  let lastArrayPartial: InferPartialOutput<OUTPUT> | undefined;
  let lastPublishedValue: string | undefined = undefined;
  let hasPublishedValue = false;

  function resetOutputState() {
    arrayStreamParser = createArrayStreamParser(output);
    lastArrayPartial = undefined;
    firstTextChunkId = undefined;
    text = '';
    textChunk = '';
    textProviderMetadata = undefined;
    lastPublishedValue = undefined;
    hasPublishedValue = false;
  }

  function enqueueChunk({
    controller,
    chunk,
  }: {
    controller: TransformStreamDefaultController<
      InternalEnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>
    >;
    chunk: EnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>;
  }) {
    controller.enqueue(chunk);
  }

  function publishTextChunk({
    controller,
    partialOutput,
  }: {
    controller: TransformStreamDefaultController<
      InternalEnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>
    >;
    partialOutput?: InferPartialOutput<OUTPUT>;
  }) {
    enqueueChunk({
      controller,
      chunk: {
        part: {
          type: 'text-delta',
          id: firstTextChunkId!,
          text: textChunk,
          providerMetadata: textProviderMetadata,
        },
        partialOutput,
      },
    });
    textChunk = '';
  }

  return new TransformStream<
    InternalTextStreamPart<TOOLS>,
    InternalEnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>
  >({
    async transform(chunk, controller) {
      if (!collectOutput) {
        controller.enqueue(
          isStreamRetryBoundaryPart(chunk)
            ? chunk
            : { part: chunk, partialOutput: undefined },
        );
        return;
      }
      if (isStreamRetryBoundaryPart(chunk)) {
        resetOutputState();
        controller.enqueue(chunk);
        return;
      }

      if (chunk.type === 'start-step') {
        resetOutputState();
      }

      // ensure that we publish the last text chunk before the step finish:
      if (chunk.type === 'finish-step' && textChunk.length > 0) {
        publishTextChunk({ controller });
      }

      if (
        chunk.type !== 'text-delta' &&
        chunk.type !== 'text-start' &&
        chunk.type !== 'text-end'
      ) {
        enqueueChunk({
          controller,
          chunk: { part: chunk, partialOutput: undefined },
        });
        return;
      }

      // we have to pick a text chunk which contains the json text
      // since we are streaming, we have to pick the first text chunk
      if (firstTextChunkId == null) {
        firstTextChunkId = chunk.id;
      } else if (chunk.id !== firstTextChunkId) {
        enqueueChunk({
          controller,
          chunk: { part: chunk, partialOutput: undefined },
        });
        return;
      }

      if (chunk.type === 'text-start') {
        enqueueChunk({
          controller,
          chunk: { part: chunk, partialOutput: undefined },
        });
        return;
      }

      if (chunk.type === 'text-end') {
        if (textChunk.length > 0) {
          publishTextChunk({ controller });
        }
        enqueueChunk({
          controller,
          chunk: { part: chunk, partialOutput: undefined },
        });
        return;
      }

      text += chunk.text;
      textChunk += chunk.text;
      textProviderMetadata = chunk.providerMetadata ?? textProviderMetadata;

      if (chunk.text.length === 0 && chunk.providerMetadata != null) {
        enqueueChunk({
          controller,
          chunk: { part: chunk, partialOutput: undefined },
        });
        return;
      }

      // Built-in arrays publish only changed snapshots, so growing arrays do
      // not need to be reparsed, revalidated, or stringified on every chunk.
      if (arrayStreamParser != null) {
        const result = await arrayStreamParser(chunk.text);
        if (result !== 'fallback') {
          if (result != null) {
            lastArrayPartial = result.partial as InferPartialOutput<OUTPUT>;
            publishTextChunk({ controller, partialOutput: lastArrayPartial });
          }
          return;
        }
        arrayStreamParser = undefined;
        if (lastArrayPartial != null) {
          lastPublishedValue = JSON.stringify(lastArrayPartial);
          hasPublishedValue = true;
        }
      }

      // only publish if partial json can be parsed:
      const result = await output.parsePartialOutput({ text });

      // null should be allowed (valid JSON value) but undefined should not:
      if (result !== undefined) {
        // only send new value if it has changed:
        // For string partials (text output), compare directly to avoid unnecessary JSON.stringify overhead
        const currentValue =
          typeof result.partial === 'string'
            ? result.partial
            : JSON.stringify(result.partial);
        if (!hasPublishedValue || currentValue !== lastPublishedValue) {
          publishTextChunk({ controller, partialOutput: result.partial });
          lastPublishedValue = currentValue;
          hasPublishedValue = true;
        }
      }
    },
  });
}

function applyStreamTextTransforms<TOOLS extends ToolSet>({
  stream,
  transforms,
  tools,
  stopStream,
}: {
  stream: ReadableStream<InternalTextStreamPart<TOOLS>>;
  transforms: Array<StreamTextTransform<TOOLS>>;
  tools: TOOLS;
  stopStream: () => void;
}): ReadableStream<InternalTextStreamPart<TOOLS>> {
  const sourceReader = stream.getReader();
  let sourceDone = false;
  let pendingBoundary: StreamRetryBoundaryPart | undefined;
  let transformedSegmentReader:
    | ReadableStreamDefaultReader<TextStreamPart<TOOLS>>
    | undefined;

  const createTransformedSegmentReader = () => {
    let segment = new ReadableStream<TextStreamPart<TOOLS>>(
      {
        async pull(controller) {
          const { done, value } = await sourceReader.read();

          if (done) {
            sourceDone = true;
            controller.close();
            return;
          }

          if (isStreamRetryBoundaryPart(value)) {
            pendingBoundary = value;
            controller.close();
            return;
          }

          controller.enqueue(value);
        },
        cancel(reason) {
          return sourceReader.cancel(reason);
        },
      },
      // Do not prefetch the next source chunk. `stopStream` is invoked from a
      // user transform and must close the gate before another chunk enters it.
      { highWaterMark: 0 },
    );

    for (const transform of transforms) {
      segment = segment.pipeThrough(
        transform({
          tools,
          stopStream,
        }),
      );
    }

    return segment.getReader();
  };

  return new ReadableStream<InternalTextStreamPart<TOOLS>>({
    async pull(controller) {
      transformedSegmentReader ??= createTransformedSegmentReader();

      const { done, value } = await transformedSegmentReader.read();

      if (!done) {
        controller.enqueue(value);
        return;
      }

      transformedSegmentReader = undefined;

      if (pendingBoundary != null) {
        controller.enqueue(pendingBoundary);
        pendingBoundary = undefined;
        return;
      }

      if (sourceDone) {
        controller.close();
      }
    },
    async cancel(reason) {
      await transformedSegmentReader?.cancel(reason);
      await sourceReader.cancel(reason);
    },
  });
}

class DefaultStreamTextResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> implements StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT> {
  private readonly _totalUsage = new DelayedPromise<
    Awaited<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['usage']>
  >();
  private readonly _finishReason = new DelayedPromise<
    Awaited<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['finishReason']>
  >();
  private readonly _rawFinishReason = new DelayedPromise<
    Awaited<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['rawFinishReason']>
  >();
  private readonly _stoppedBy = new DelayedPromise<StoppedBy | undefined>();
  private readonly _steps = new DelayedPromise<
    Awaited<StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>['steps']>
  >();
  private readonly _initialResponseMessages = new DelayedPromise<
    Array<ResponseMessage>
  >();

  private outputPromise: Promise<InferCompleteOutput<OUTPUT>> | undefined;

  private readonly addStream: (
    stream: ReadableStream<InternalTextStreamPart<TOOLS>>,
    callbacks?: {
      onError?: (error: unknown) => void;
      onCancel?: () => void;
    },
  ) => void;

  private readonly closeStream: () => void;

  private baseStream: ReadableStream<
    EnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>
  >;

  private outputSpecification: OUTPUT | undefined;

  private tools: TOOLS | undefined;

  private readonly retention: StreamTextRetention;
  private streamClaimed = false;

  constructor({
    retention,
    model,
    telemetry,
    headers,
    settings,
    maxRetries: maxRetriesArg,
    streamRetries: streamRetriesArg,
    abortSignal,
    stepTimeoutMs,
    stepAbortController,
    firstChunkTimeoutMs,
    firstChunkAbortController,
    chunkTimeoutMs,
    chunkAbortController,
    instructions,
    system,
    prompt,
    messages,
    allowSystemInMessages,
    experimental_sandbox: sandbox,
    steeringRun,
    tools,
    toolChoice,
    transforms,
    activeTools,
    toolOrder,
    toolCallConcurrency,
    repairToolCall,
    refineToolInput,
    stopConditions,
    output,
    toolApproval,
    experimental_toolCallers,
    experimental_toolApprovalSecret,
    providerOptions,
    prepareStep,
    prepareRetry,
    now,
    generateId,
    generateCallId,
    timeout,
    onChunk,
    onError,
    canRetryStreamViaOnError: canRetryStreamViaOnErrorArg,
    onEnd,
    onAbort,
    onStepFinish,
    onStepError,
    onWarning,
    onStart,
    onStepStart,
    onLanguageModelCallStart,
    onLanguageModelCallEnd,
    onToolExecutionStart,
    onToolExecutionEnd,
    runtimeContext,
    toolsContext,
    download,
    include,
  }: {
    retention: StreamTextRetention;
    model: LanguageModelV4;
    telemetry: TelemetryOptions<RUNTIME_CONTEXT, TOOLS> | undefined;
    headers: Record<string, string | undefined> | undefined;
    settings: LanguageModelCallOptions;
    maxRetries: number | undefined;
    streamRetries: number | undefined;
    abortSignal: AbortSignal | undefined;
    stepTimeoutMs: number | undefined;
    stepAbortController: AbortController | undefined;
    firstChunkTimeoutMs: number | undefined;
    firstChunkAbortController: AbortController | undefined;
    chunkTimeoutMs: number | undefined;
    chunkAbortController: AbortController | undefined;
    toolsContext: InferToolSetContext<TOOLS>;
    runtimeContext: RUNTIME_CONTEXT;
    instructions: Prompt['instructions'];
    system: Prompt['system'];
    prompt: Prompt['prompt'];
    messages: Prompt['messages'];
    allowSystemInMessages: Prompt['allowSystemInMessages'];
    experimental_sandbox: SandboxSession | undefined;
    steeringRun: SteeringRun | undefined;
    tools: TOOLS | undefined;
    toolChoice: ToolChoice<TOOLS> | undefined;
    transforms: Array<StreamTextTransform<TOOLS>>;
    activeTools: ActiveTools<TOOLS>;
    toolOrder: ToolOrder<TOOLS>;
    toolCallConcurrency: number | undefined;
    repairToolCall: ToolCallRepairFunction<TOOLS> | undefined;
    refineToolInput: ToolInputRefinement<TOOLS> | undefined;
    stopConditions: Array<
      StopCondition<NoInfer<TOOLS>, NoInfer<RUNTIME_CONTEXT>>
    >;
    output: OUTPUT | undefined;
    toolApproval: ToolApprovalConfiguration<TOOLS, RUNTIME_CONTEXT> | undefined;
    experimental_toolCallers: Experimental_ToolCallers<TOOLS> | undefined;
    experimental_toolApprovalSecret: string | Uint8Array | undefined;
    providerOptions: ProviderOptions | undefined;
    prepareStep:
      | PrepareStepFunction<NoInfer<TOOLS>, NoInfer<RUNTIME_CONTEXT>>
      | undefined;
    prepareRetry:
      | PrepareRetryFunction<NoInfer<TOOLS>, NoInfer<RUNTIME_CONTEXT>>
      | undefined;
    now: () => number;
    generateId: () => string;
    generateCallId: () => string;
    timeout: TimeoutConfiguration<TOOLS> | undefined;
    download: DownloadFunction | undefined;
    include: Required<StreamTextInclude>;

    // callbacks:
    onChunk: undefined | StreamTextOnChunkCallback<TOOLS>;
    onError: StreamTextOnErrorHandler;
    canRetryStreamViaOnError: boolean;
    onEnd:
      | undefined
      | StreamTextOnEndCallback<
          NoInfer<TOOLS>,
          NoInfer<RUNTIME_CONTEXT>,
          NoInfer<OUTPUT>
        >;
    onAbort:
      | undefined
      | StreamTextOnAbortCallback<NoInfer<TOOLS>, NoInfer<RUNTIME_CONTEXT>>;
    onStepFinish:
      | undefined
      | GenerateTextOnStepFinishCallback<
          NoInfer<TOOLS>,
          NoInfer<RUNTIME_CONTEXT>
        >;
    onStepError:
      | undefined
      | GenerateTextOnStepErrorCallback<
          NoInfer<TOOLS>,
          NoInfer<RUNTIME_CONTEXT>,
          NoInfer<OUTPUT>
        >;
    onWarning: undefined | LogWarningsFunction;
    onStart:
      | undefined
      | GenerateTextOnStartCallback<
          NoInfer<TOOLS>,
          NoInfer<RUNTIME_CONTEXT>,
          NoInfer<OUTPUT>
        >;
    onStepStart:
      | undefined
      | GenerateTextOnStepStartCallback<
          NoInfer<TOOLS>,
          NoInfer<RUNTIME_CONTEXT>,
          NoInfer<OUTPUT>
        >;
    onLanguageModelCallStart: undefined | OnLanguageModelCallStartCallback;
    onLanguageModelCallEnd:
      | undefined
      | OnLanguageModelCallEndCallback<NoInfer<TOOLS>>;
    onToolExecutionStart: undefined | OnToolExecutionStartCallback<TOOLS>;
    onToolExecutionEnd: undefined | OnToolExecutionEndCallback<TOOLS>;
  }) {
    this.retention = retention;
    this.outputSpecification = output;
    this.tools = tools;
    const resolvedToolCallers = resolveToolCallerConfiguration({
      tools,
      toolCallers: experimental_toolCallers,
    });
    const prepareToolSearch = createToolSearchState({
      tools,
      toolCallers: resolvedToolCallers,
    });

    const telemetryDispatcher = createRestrictedTelemetryDispatcher<
      TOOLS,
      RUNTIME_CONTEXT,
      OUTPUT
    >({
      telemetry,
      includeRuntimeContext: telemetry?.includeRuntimeContext,
      includeToolsContext: telemetry?.includeToolsContext,
    });

    // promise to ensure that the step has been fully processed by the event processor
    // before a new step is started. This is required because the continuation condition
    // needs the updated steps to determine if another step is needed.
    let stepFinish!: DelayedPromise<void>;

    const logCallWarnings = createLogWarnings(onWarning);

    let recordedContent: Array<ContentPart<TOOLS>> = [];
    let recordedFinishReason: FinishReason | undefined;
    let recordedRawFinishReason: string | undefined;
    let recordedStoppedBy: StoppedBy | undefined;
    let recordedTotalUsage: LanguageModelUsage | undefined;
    let recordedRequest: Omit<LanguageModelRequestMetadata, 'messages'> = {};
    let recordedRequestMessages: Array<ModelMessage> = [];
    let recordedWarnings: Array<CallWarning> = [];
    let recordedPromptWarnings: Array<CallWarning> = [];
    let recordedSteps: StepResult<TOOLS, RUNTIME_CONTEXT>[] = [];
    const initialResponseMessages: Array<ResponseMessage> = [];
    let stepMessagesForNextStep: Array<ModelMessage> | undefined;
    let currentStepMessages: Array<ModelMessage> = [];
    let currentStepSteeringMessages: Array<UserModelMessage> = [];
    let isAborted = false;
    let currentStepModel = model;

    // provider-assigned text/reasoning part IDs are only unique within a
    // single model call (e.g. Anthropic uses the content block index, which
    // restarts at 0 for every call), so colliding IDs are remapped to keep
    // them unique across the whole multi-step stream:
    const createPartIdReserver = () => {
      const usedIds = new Set<string>();

      return (id: string) => {
        if (!usedIds.has(id)) {
          usedIds.add(id);
          return id;
        }

        const generatedId = generateId();
        let uniqueId = generatedId;
        let suffix = 0;

        while (usedIds.has(uniqueId)) {
          uniqueId = `${generatedId}-${++suffix}`;
        }

        usedIds.add(uniqueId);
        return uniqueId;
      };
    };

    const reserveTextPartId = createPartIdReserver();
    const reserveReasoningPartId = createPartIdReserver();

    // Track provider-executed tool calls that support deferred results
    // (e.g., code_execution in programmatic tool calling scenarios).
    // These tools may not return their results in the same turn as their call.
    const pendingDeferredToolCalls = new Map<string, { toolName: string }>();

    let activeTextContent: Record<
      string,
      {
        type: 'text';
        text: string;
        citations?: Array<Citation>;
        providerMetadata: ProviderMetadata | undefined;
      }
    > = createIdMap();

    let activeReasoningContent: Record<
      string,
      {
        type: 'reasoning';
        text: string;
        providerMetadata: ProviderMetadata | undefined;
      }
    > = createIdMap();
    let recordedNoOutputError: NoOutputGeneratedError | undefined;
    const errorsHandledForStreamRetry = new Set<unknown>();

    // the step that has started but not ended and its last error that was not
    // handled by a stream retry, reported to onStepError when the stream ends
    // before the step produces a result:
    let openStep:
      | {
          event: GenerateTextStepStartEvent<TOOLS, RUNTIME_CONTEXT, OUTPUT>;
          error?: unknown;
        }
      | undefined;

    const notifyStepError = async (error: unknown) => {
      if (openStep == null || abortSignal?.aborted) {
        return;
      }

      const { event } = openStep;
      openStep = undefined;

      await notify({
        event: { ...event, error },
        callbacks: [onStepError, telemetryDispatcher.onStepError],
      });
    };

    const eventProcessor = new TransformStream<
      InternalEnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>,
      EnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>
    >({
      async transform(chunk, controller) {
        if (isStreamRetryBoundaryPart(chunk)) {
          const retryBoundary = chunk[streamRetryBoundarySymbol];
          recordedContent = [];
          activeReasoningContent = createIdMap();
          activeTextContent = createIdMap();
          recordedRequest = retryBoundary.request;
          recordedRequestMessages = retryBoundary.request.messages ?? [];
          recordedWarnings = retryBoundary.warnings;
          if (retryBoundary.model !== undefined) {
            currentStepModel = retryBoundary.model;
          }
          if (retryBoundary.messages !== undefined) {
            currentStepMessages = retryBoundary.messages;
          }
          return;
        }

        const { part } = chunk;
        controller.enqueue(chunk); // forward the chunk to the next stream

        const callbacksHandledForStreamRetry =
          part.type === 'error' && errorsHandledForStreamRetry.has(part.error);

        if (!callbacksHandledForStreamRetry) {
          await notify({
            event: { chunk: part },
            callbacks: onChunk,
          });
        }

        if (part.type === 'error') {
          const error = wrapGatewayError(part.error);

          if (NoOutputGeneratedError.isInstance(error)) {
            recordedNoOutputError = error;
          }

          if (callbacksHandledForStreamRetry) {
            errorsHandledForStreamRetry.delete(part.error);
          } else {
            if (openStep != null) {
              openStep.error = error;
            }
            await notify({
              event: { error },
              callbacks: async event => {
                await onError(event);
              },
            });
          }
        }

        if (
          part.type === 'custom' ||
          part.type === 'source' ||
          part.type === 'tool-call' ||
          part.type === 'tool-approval-request' ||
          part.type === 'tool-approval-response' ||
          part.type === 'tool-error'
        ) {
          if (retention.collectContent) recordedContent.push(part);
        }

        if (part.type === 'text-start') {
          activeTextContent[part.id] = {
            type: 'text',
            text: '',
            providerMetadata: part.providerMetadata,
          };

          if (retention.collectContent)
            recordedContent.push(activeTextContent[part.id]);
        }

        if (part.type === 'text-delta') {
          const activeText = activeTextContent[part.id];

          if (activeText == null) {
            controller.enqueue({
              part: {
                type: 'error',
                error: `text part ${part.id} not found`,
              },
              partialOutput: undefined,
            });
            return;
          }

          if (retention.collectContent) activeText.text += part.text;
          activeText.providerMetadata =
            part.providerMetadata ?? activeText.providerMetadata;
        }

        if (part.type === 'text-end') {
          const activeText = activeTextContent[part.id];

          if (activeText == null) {
            controller.enqueue({
              part: {
                type: 'error',
                error: `text part ${part.id} not found`,
              },
              partialOutput: undefined,
            });
            return;
          }

          activeText.providerMetadata =
            part.providerMetadata ?? activeText.providerMetadata;

          if (part.citations != null) {
            activeText.citations = part.citations;
          }

          delete activeTextContent[part.id];
        }

        if (part.type === 'reasoning-start') {
          activeReasoningContent[part.id] = {
            type: 'reasoning',
            text: '',
            providerMetadata: part.providerMetadata,
          };

          if (retention.collectContent)
            recordedContent.push(activeReasoningContent[part.id]);
        }

        if (part.type === 'reasoning-delta') {
          const activeReasoning = activeReasoningContent[part.id];

          if (activeReasoning == null) {
            controller.enqueue({
              part: {
                type: 'error',
                error: `reasoning part ${part.id} not found`,
              },
              partialOutput: undefined,
            });
            return;
          }

          if (retention.collectContent) activeReasoning.text += part.text;
          activeReasoning.providerMetadata =
            part.providerMetadata ?? activeReasoning.providerMetadata;
        }

        if (part.type === 'reasoning-end') {
          const activeReasoning = activeReasoningContent[part.id];

          if (activeReasoning == null) {
            controller.enqueue({
              part: {
                type: 'error',
                error: `reasoning part ${part.id} not found`,
              },
              partialOutput: undefined,
            });
            return;
          }

          activeReasoning.providerMetadata =
            part.providerMetadata ?? activeReasoning.providerMetadata;

          delete activeReasoningContent[part.id];
        }

        if (part.type === 'file' || part.type === 'reasoning-file') {
          if (retention.collectContent)
            recordedContent.push({
              type: part.type,
              file: part.file,
              ...(part.providerMetadata != null
                ? { providerMetadata: part.providerMetadata }
                : {}),
            });
        }

        if (part.type === 'tool-result' && !part.preliminary) {
          if (retention.collectContent) recordedContent.push(part);
        }

        if (part.type === 'start-step') {
          // reset the recorded data when a new step starts:
          recordedContent = [];
          activeReasoningContent = createIdMap();
          activeTextContent = createIdMap();

          recordedRequest = part.request;
          recordedWarnings = part.warnings;
        }

        if (part.type === 'finish-step') {
          const stepResponseMessages = await toResponseMessages({
            content: recordedContent,
            tools,
          });

          // Add step information (after response messages are updated):
          const currentStepResult: StepResult<TOOLS, RUNTIME_CONTEXT> =
            new DefaultStepResult({
              callId,
              stepNumber: recordedSteps.length,
              provider: currentStepModel.provider,
              modelId: currentStepModel.modelId,
              runtimeContext,
              toolsContext,
              content: recordedContent,
              finishReason: part.finishReason,
              rawFinishReason: part.rawFinishReason,
              usage: part.usage,
              performance: part.performance,
              warnings: recordedWarnings,
              request: {
                ...recordedRequest,
                messages: include.requestMessages
                  ? cloneModelMessages(recordedRequestMessages)
                  : undefined,
              },
              response: {
                ...part.response,
                messages: cloneModelMessages(stepResponseMessages),
              },
              providerMetadata: part.providerMetadata,
              steeringMessages: currentStepSteeringMessages,
            });

          openStep = undefined;

          await notify({
            event: currentStepResult,
            callbacks: [onStepFinish, telemetryDispatcher.onStepEnd],
          });

          logCallWarnings({
            warnings: recordedWarnings.filter(
              warning => !recordedPromptWarnings.includes(warning),
            ),
            provider: currentStepModel.provider,
            model: currentStepModel.modelId,
          });

          recordedSteps.push(currentStepResult);
          stepMessagesForNextStep = [
            ...currentStepMessages,
            ...stepResponseMessages,
          ];

          // resolve the promise to signal that the step has been fully processed
          // by the event processor:
          stepFinish.resolve();
        }

        if (part.type === 'finish') {
          recordedTotalUsage = part.totalUsage;
          recordedFinishReason = part.finishReason;
          recordedRawFinishReason = part.rawFinishReason;
          recordedStoppedBy = part.stoppedBy;
        }
      },

      async flush(controller) {
        // steering messages that are still waiting cannot be delivered anymore:
        steeringRun?.end(
          recordedSteps.length === 0 || recordedNoOutputError != null
            ? 'error'
            : 'finished',
        );

        try {
          const noOutputError = new NoOutputGeneratedError({
            message: 'No output generated. Check the stream for errors.',
          });

          // a step that started without producing a result has failed:
          await notifyStepError(openStep?.error ?? noOutputError);

          // reject when no output was generated or an incomplete model stream
          // ended a continuation step:
          if (recordedSteps.length === 0 || recordedNoOutputError != null) {
            const error = abortSignal?.aborted
              ? abortSignal.reason
              : (recordedNoOutputError ?? noOutputError);

            // an incomplete model stream is not reported to telemetry by the
            // stream itself, so report it here to close open spans:
            if (recordedNoOutputError != null && !abortSignal?.aborted) {
              await telemetryDispatcher.onError?.({
                callId,
                error: recordedNoOutputError,
              });
            }

            self.rejectResultPromises(error);

            return; // no steps recorded (e.g. in error scenario)
          }

          // derived:
          const finishReason = recordedFinishReason ?? 'other';
          const totalUsage =
            recordedTotalUsage ?? createNullLanguageModelUsage();

          // from finish:
          self._finishReason.resolve(finishReason);
          self._rawFinishReason.resolve(recordedRawFinishReason);
          self._stoppedBy.resolve(recordedStoppedBy);
          self._totalUsage.resolve(totalUsage);

          // aggregate results:
          self._steps.resolve(retention.replay ? recordedSteps : []);

          if (isAborted) {
            return;
          }

          // call onEnd callback:
          const finalStep = recordedSteps[recordedSteps.length - 1];
          const content = recordedSteps.flatMap(step => step.content);
          const files = recordedSteps.flatMap(step => step.files);
          const sources = recordedSteps.flatMap(step => step.sources);
          const toolCalls = recordedSteps.flatMap(step => step.toolCalls);
          const staticToolCalls = recordedSteps.flatMap(
            step => step.staticToolCalls,
          );
          const dynamicToolCalls = recordedSteps.flatMap(
            step => step.dynamicToolCalls,
          );
          const toolResults = recordedSteps.flatMap(step => step.toolResults);
          const staticToolResults = recordedSteps.flatMap(
            step => step.staticToolResults,
          );
          const dynamicToolResults = recordedSteps.flatMap(
            step => step.dynamicToolResults,
          );
          const warnings = recordedSteps.flatMap(step => step.warnings ?? []);
          const onEndWithOutput =
            onEnd == null
              ? undefined
              : async (event: GenerateTextEndEvent<TOOLS, RUNTIME_CONTEXT>) => {
                  const parsedOutput =
                    output == null
                      ? undefined
                      : await (
                          retention.replay
                            ? self.getOutputPromise()
                            : self.parseOutput(finalStep)
                        ).catch(() => undefined);

                  await onEnd({
                    ...event,
                    ...(output != null ? { output: parsedOutput } : {}),
                  });
                };

          const onEndEvent = {
            callId,
            toolsContext: finalStep.toolsContext,
            stepNumber: finalStep.stepNumber,
            model: finalStep.model,
            runtimeContext: finalStep.runtimeContext,
            finishReason: finalStep.finishReason,
            rawFinishReason: finalStep.rawFinishReason,
            stoppedBy: recordedStoppedBy,
            usage: totalUsage,
            totalUsage,
            content,
            text: finalStep.text,
            reasoning: finalStep.reasoning,
            reasoningText: finalStep.reasoningText,
            files,
            sources,
            toolCalls,
            staticToolCalls,
            dynamicToolCalls,
            toolResults,
            staticToolResults,
            dynamicToolResults,
            responseMessages: [
              ...initialResponseMessages,
              ...recordedSteps.flatMap(step => step.response.messages),
            ],
            warnings,
            request: finalStep.request,
            response: finalStep.response,
            providerMetadata: finalStep.providerMetadata,
            steps: recordedSteps,
            finalStep,
          };

          await Promise.all([
            notify({
              event: onEndEvent,
              callbacks: onEndWithOutput,
            }),
            notify({
              event: onEndEvent,
              callbacks: telemetryDispatcher.onEnd,
            }),
          ]);
        } catch (error) {
          controller.error(error);
        } finally {
          if (!retention.replay) {
            // Replace our references; never mutate arrays delivered to callbacks.
            recordedSteps = [];
            recordedContent = [];
            recordedRequestMessages = [];
            currentStepMessages = [];
            stepMessagesForNextStep = undefined;
            activeTextContent = createIdMap();
            activeReasoningContent = createIdMap();
          }
        }
      },
    });

    // initialize the stitchable stream and the transformed stream:
    const stitchableStream =
      createStitchableStream<InternalTextStreamPart<TOOLS>>();
    this.addStream = stitchableStream.addStream;
    this.closeStream = stitchableStream.close;

    // resilient stream that handles abort signals and errors:
    const reader = stitchableStream.stream.getReader();
    const cancelOnAbort = () => {
      // Result promises must settle before any potentially stalled callback.
      this.rejectResultPromises(abortSignal?.reason);
      // Cancelling the reader releases a pending read immediately, even when
      // the provider body or its cancellation promise does not settle.
      void reader.cancel(abortSignal?.reason).catch(() => {});
    };
    const removeAbortListener = () =>
      abortSignal?.removeEventListener('abort', cancelOnAbort);
    let stream = new ReadableStream<InternalTextStreamPart<TOOLS>>({
      async start(controller) {
        // send start event:
        controller.enqueue({ type: 'start' });
        abortSignal?.addEventListener('abort', cancelOnAbort, { once: true });
        if (abortSignal?.aborted) {
          cancelOnAbort();
        }
      },

      async pull(controller) {
        // abort handling:
        async function abort() {
          isAborted = true;
          removeAbortListener();
          steeringRun?.end('aborted');

          await notify({
            event: {
              callId,
              steps: recordedSteps,
              ...(abortSignal?.reason !== undefined
                ? { reason: abortSignal.reason }
                : {}),
            },
            callbacks: [onAbort, telemetryDispatcher.onAbort],
          });
          controller.enqueue({
            type: 'abort',
            // The `reason` is usually of type DOMException, but it can also be of any type,
            // so we use getErrorMessage for serialization because it is already designed to accept values of the unknown type.
            // See: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/reason
            ...(abortSignal?.reason !== undefined
              ? { reason: getErrorMessage(abortSignal.reason) }
              : {}),
          });
          controller.close();
        }

        try {
          const { done, value } = await reader.read();

          if (abortSignal?.aborted) {
            await abort();
            return;
          }

          if (done) {
            removeAbortListener();
            controller.close();
            return;
          }

          controller.enqueue(value);
        } catch (error) {
          removeAbortListener();
          if (isAbortError(error) && abortSignal?.aborted) {
            await abort();
          } else {
            steeringRun?.end('error');
            // an erroring stream skips the event processor flush:
            await notifyStepError(wrapGatewayError(error));
            await telemetryDispatcher.onError?.({ callId, error });
            controller.error(error);
          }
        }
      },

      cancel(reason) {
        removeAbortListener();
        steeringRun?.end('aborted');
        return reader.cancel(reason);
      },
    });

    // introduce a gate that prevent further tokens from
    // being emitted after a transform calls stopStream
    let isRunning = true;
    stream = stream.pipeThrough(
      new TransformStream({
        async transform(chunk, controller) {
          if (isRunning) {
            controller.enqueue(chunk);
          }
        },
      }),
    );

    // Transform each retry attempt independently. The retry boundary is
    // intercepted outside user transforms, so transforms may filter or
    // reconstruct any public stream part without losing logical isolation.
    stream = applyStreamTextTransforms({
      stream,
      transforms,
      tools: tools ?? ({} as TOOLS),
      stopStream() {
        stitchableStream.terminate();
        isRunning = false;
      },
    });

    this.baseStream = stream
      .pipeThrough(
        createOutputTransformStream(
          output ?? text(),
          retention.replay || output != null,
        ),
      )
      .pipeThrough(eventProcessor);

    const { maxRetries } = prepareRetries({
      maxRetries: maxRetriesArg,
      abortSignal,
    });
    const { maxRetries: validatedStreamRetries } = prepareRetries({
      maxRetries: streamRetriesArg,
      abortSignal,
      parameter: 'streamRetries',
      defaultMaxRetries: 0,
    });
    const streamRetries = prepareRetry != null ? 0 : validatedStreamRetries;
    const canRetryStreamViaOnError =
      prepareRetry != null ? false : canRetryStreamViaOnErrorArg;

    if (prepareRetry != null && streamRetriesArg != null) {
      logCallWarnings({
        warnings: [
          {
            type: 'unsupported',
            feature: 'streamRetries',
            details:
              'streamRetries is ignored when prepareRetry is configured.',
          },
        ],
        provider: model.provider,
        model: model.modelId,
      });
    }

    const callSettings = prepareLanguageModelCallOptions(settings);

    const self = this;

    const callId = generateCallId();

    (async () => {
      const initialPrompt = await standardizePrompt({
        instructions,
        system,
        prompt,
        messages,
        allowSystemInMessages,
      } as Prompt);

      const startEvent = {
        callId,
        operationId: 'ai.streamText',
        provider: model.provider,
        modelId: model.modelId,
        instructions: initialPrompt.instructions,
        messages: initialPrompt.messages,
        tools,
        toolChoice,
        activeTools,
        toolOrder,
        maxOutputTokens: callSettings.maxOutputTokens,
        temperature: callSettings.temperature,
        topP: callSettings.topP,
        topK: callSettings.topK,
        presencePenalty: callSettings.presencePenalty,
        frequencyPenalty: callSettings.frequencyPenalty,
        stopSequences: callSettings.stopSequences,
        seed: callSettings.seed,
        reasoning: callSettings.reasoning,
        maxRetries,
        timeout,
        headers,
        providerOptions,
        output,
        runtimeContext,
        toolsContext,
      };

      const streamTextTracingChannelContext =
        telemetryDispatcher.startTracingChannelContext?.({
          type: 'streamText',
          event: startEvent,
          completion: self._totalUsage.promise.then(() => undefined),
        });
      // Re-enter the streamText tracing context after stream setup returns.
      const runInStreamTextTracingChannelContext = <T>(execute: () => T): T =>
        streamTextTracingChannelContext?.run(execute) ?? execute();
      const runInTracingChannelSpanInStreamText =
        telemetryDispatcher.runInTracingChannelSpan == null
          ? undefined
          : <T>(
              options: Parameters<
                NonNullable<TelemetryDispatcher['runInTracingChannelSpan']>
              >[0] & {
                execute: () => PromiseLike<T>;
              },
            ) =>
              runInStreamTextTracingChannelContext(() =>
                telemetryDispatcher.runInTracingChannelSpan!(options),
              );

      await notify({
        event: startEvent,
        callbacks: [onStart, telemetryDispatcher.onStart],
      });

      const initialMessages = initialPrompt.messages;
      let instructionsForNextStep = initialPrompt.instructions;

      const { approvedToolApprovals, deniedToolApprovals } =
        collectToolApprovals<TOOLS>({ messages: initialMessages });

      // initial tool execution step stream
      if (deniedToolApprovals.length > 0 || approvedToolApprovals.length > 0) {
        const {
          approvedToolApprovals: localApprovedToolApprovals,
          deniedToolApprovals: revalidationDeniedToolApprovals,
          invalidToolApprovals,
        } = await validateApprovedToolApprovals<TOOLS, RUNTIME_CONTEXT>({
          approvedToolApprovals: approvedToolApprovals.filter(
            toolApproval => !toolApproval.toolCall.providerExecuted,
          ),
          tools,
          toolApproval,
          messages: initialMessages,
          toolsContext,
          runtimeContext,
          toolApprovalSecret: experimental_toolApprovalSecret,
          refineToolInput,
        });

        const localDeniedToolApprovals = [
          ...deniedToolApprovals.filter(
            toolApproval => !toolApproval.toolCall.providerExecuted,
          ),
          ...revalidationDeniedToolApprovals,
        ];
        const localDeniedToolApprovalsWithoutResults =
          localDeniedToolApprovals.filter(
            toolApproval => toolApproval.existingToolResult == null,
          );

        const deniedProviderExecutedToolApprovals = deniedToolApprovals.filter(
          toolApproval => toolApproval.toolCall.providerExecuted,
        );

        let toolExecutionStepStreamController:
          | ReadableStreamDefaultController<TextStreamPart<TOOLS>>
          | undefined;
        const toolExecutionStepStream = new ReadableStream<
          TextStreamPart<TOOLS>
        >({
          start(controller) {
            toolExecutionStepStreamController = controller;
          },
        });

        self.addStream(toolExecutionStepStream);

        try {
          for (const toolApproval of [
            ...localDeniedToolApprovals,
            ...deniedProviderExecutedToolApprovals,
          ]) {
            toolExecutionStepStreamController?.enqueue({
              type: 'tool-output-denied',
              toolCallId: toolApproval.toolCall.toolCallId,
              toolName: toolApproval.toolCall.toolName,
            } as StaticToolOutputDenied<TOOLS>);
          }

          for (const toolApproval of invalidToolApprovals) {
            toolExecutionStepStreamController?.enqueue({
              type: 'tool-error',
              toolCallId: toolApproval.toolCall.toolCallId,
              toolName: toolApproval.toolCall.toolName,
              input: toolApproval.toolCall.input,
              error: getErrorMessage(toolApproval.error),
              title: toolApproval.toolCall.title,
              ...(toolApproval.toolCall.dynamic === true
                ? { dynamic: true as const }
                : {}),
              ...(toolApproval.toolCall.toolMetadata != null
                ? { toolMetadata: toolApproval.toolCall.toolMetadata }
                : {}),
            } as TextStreamPart<TOOLS>);
          }

          const toolOutputs: Array<ToolOutput<TOOLS>> = [];

          await mapWithConcurrency({
            items: localApprovedToolApprovals,
            concurrency: toolCallConcurrency,
            abortSignal,
            execute: async toolApproval => {
              const result = await executeToolCall({
                toolCall: toolApproval.toolCall,
                tools,
                callId,
                messages: initialMessages,
                abortSignal,
                timeout,
                experimental_sandbox: sandbox,
                toolsContext,
                onToolExecutionStart: filterNullable(
                  onToolExecutionStart,
                  telemetryDispatcher.onToolExecutionStart,
                ),
                onToolExecutionEnd: filterNullable(
                  onToolExecutionEnd,
                  telemetryDispatcher.onToolExecutionEnd,
                ),
                executeToolInTelemetryContext: telemetryDispatcher.executeTool,
                runInTracingChannelSpan: runInTracingChannelSpanInStreamText,
                onPreliminaryToolResult: result => {
                  toolExecutionStepStreamController?.enqueue(result);
                },
              });

              if (result != null) {
                toolExecutionStepStreamController?.enqueue(result.output);
                toolOutputs.push(result.output);
              }
            },
          });

          // Local tool results (approved + denied) are sent as tool results:
          if (
            toolOutputs.length > 0 ||
            localDeniedToolApprovalsWithoutResults.length > 0 ||
            invalidToolApprovals.length > 0
          ) {
            const localToolContent: ToolContent = [];

            // add regular tool results for approved tool calls:
            for (const output of toolOutputs) {
              localToolContent.push({
                type: 'tool-result' as const,
                toolCallId: output.toolCallId,
                toolName: output.toolName,
                output: await createToolModelOutput({
                  toolCallId: output.toolCallId,
                  input: output.input,
                  tool: getOwn(tools, output.toolName),
                  output:
                    output.type === 'tool-result'
                      ? output.output
                      : output.error,
                  errorMode: output.type === 'tool-error' ? 'text' : 'none',
                }),
              });
            }

            // Report invalid approved tool calls to the model without
            // executing them. Repairing the input after approval would change
            // the operation that the user authorized.
            for (const toolApproval of invalidToolApprovals) {
              localToolContent.push({
                type: 'tool-result' as const,
                toolCallId: toolApproval.toolCall.toolCallId,
                toolName: toolApproval.toolCall.toolName,
                output: await createToolModelOutput({
                  toolCallId: toolApproval.toolCall.toolCallId,
                  input: toolApproval.toolCall.input,
                  tool: getOwn(tools, toolApproval.toolCall.toolName),
                  output: toolApproval.error,
                  errorMode: 'text',
                }),
              });
            }

            // add execution denied tool results for denied local tool approvals:
            for (const toolApproval of localDeniedToolApprovalsWithoutResults) {
              localToolContent.push({
                type: 'tool-result' as const,
                toolCallId: toolApproval.toolCall.toolCallId,
                toolName: toolApproval.toolCall.toolName,
                output: {
                  type: 'execution-denied' as const,
                  reason: toolApproval.approvalResponse.reason,
                },
              });
            }

            initialResponseMessages.push({
              role: 'tool',
              content: localToolContent,
            });
          }
        } finally {
          toolExecutionStepStreamController?.close();
        }
      }

      self._initialResponseMessages.resolve(initialResponseMessages);

      async function streamStep({
        currentStep,
        usage,
        redo,
      }: {
        currentStep: number;
        usage: LanguageModelUsage;

        // A step that a steering interrupt cancelled is made again as the same
        // step. Its timeout keeps running and its tracing span stays open, so
        // that the step is not timed or traced twice.
        redo?: {
          steeringMessages: Array<UserModelMessage>;
          deliveredSteeringMessages: Array<UserModelMessage>;
          stepStart: { notified: boolean; enqueued: boolean };
          stepTimeoutId: ReturnType<typeof setTimeout> | undefined;
          stepTracingChannelContext: TracingChannelContext | undefined;
          stepStartState: {
            instructions: Instructions | undefined;
            runtimeContext: RUNTIME_CONTEXT;
            toolsContext: InferToolSetContext<TOOLS>;
          };
        };
      }) {
        // Set up step timeout if configured
        const stepTimeoutId =
          redo != null
            ? redo.stepTimeoutId
            : setAbortTimeout({
                abortController: stepAbortController,
                label: 'Step',
                timeoutMs: stepTimeoutMs,
              });

        // The first-content timeout is armed when the provider response stream
        // starts and is cleared by the first semantic output chunk.
        let firstChunkTimeoutId: ReturnType<typeof setTimeout> | undefined;

        function startFirstChunkTimeout() {
          if (abortSignal?.aborted) {
            return;
          }

          firstChunkTimeoutId = setAbortTimeout({
            abortController: firstChunkAbortController,
            label: 'First chunk',
            timeoutMs: firstChunkTimeoutMs,
          });
        }

        function clearFirstChunkTimeout() {
          if (firstChunkTimeoutId != null) {
            clearTimeout(firstChunkTimeoutId);
            firstChunkTimeoutId = undefined;
          }
        }

        // Chunk timeout tracking starts after semantic output begins and is
        // reset only by subsequent semantic output chunks.
        let chunkTimeoutId: ReturnType<typeof setTimeout> | undefined;

        function resetChunkTimeout() {
          if (chunkTimeoutId != null) {
            clearTimeout(chunkTimeoutId);
          }
          if (abortSignal?.aborted) {
            return;
          }
          chunkTimeoutId = setAbortTimeout({
            abortController: chunkAbortController,
            label: 'Chunk',
            timeoutMs: chunkTimeoutMs,
          });
        }

        function clearChunkTimeout() {
          if (chunkTimeoutId != null) {
            clearTimeout(chunkTimeoutId);
            chunkTimeoutId = undefined;
          }
        }

        function clearModelOutputTimeouts() {
          clearFirstChunkTimeout();
          clearChunkTimeout();
        }

        function clearStepTimeout() {
          if (stepTimeoutId != null) {
            clearTimeout(stepTimeoutId);
          }
        }

        function clearStepTimeouts() {
          clearStepTimeout();
          clearModelOutputTimeouts();
        }

        function cleanupStepTimeouts() {
          abortSignal?.removeEventListener('abort', cleanupStepTimeouts);
          clearStepTimeouts();
        }

        // The step's stream is registered lazily and consumed long after this
        // function returns, so its timers must stay armed past setup. When the
        // merged abort signal fires, drop all step-scoped timers so none
        // outlives the step.
        abortSignal?.addEventListener('abort', cleanupStepTimeouts, {
          once: true,
        });

        try {
          if (redo == null) {
            stepFinish = new DelayedPromise<void>();
          }
          const stepTracingChannelContext =
            redo != null
              ? redo.stepTracingChannelContext
              : telemetryDispatcher.startTracingChannelContext?.({
                  type: 'step',
                  event: { callId, stepNumber: currentStep },
                  completion: stepFinish.promise,
                });
          // Re-enter the current step before creating child spans.
          const runInStepTracingChannelContext = <T>(execute: () => T): T =>
            stepTracingChannelContext?.run(execute) ?? execute();

          const responseMessagesFromPreviousSteps = recordedSteps.flatMap(
            step => step.response.messages,
          );
          const accumulatedResponseMessages = [
            ...initialResponseMessages,
            ...responseMessagesFromPreviousSteps,
          ];
          const steeringMessages = [
            ...(redo?.steeringMessages ?? []),
            ...(steeringRun?.takeMessages() ?? []),
          ];

          // prepareStep runs again when the step is redone. It must get the
          // instructions and contexts that the step started with, not the ones
          // that it returned for the cancelled model call:
          const stepStartState = redo?.stepStartState ?? {
            instructions: instructionsForNextStep,
            runtimeContext,
            toolsContext,
          };
          instructionsForNextStep = stepStartState.instructions;
          runtimeContext = stepStartState.runtimeContext;
          toolsContext = stepStartState.toolsContext;

          const stepInputMessages = [
            ...(stepMessagesForNextStep ?? [
              ...initialMessages,
              ...initialResponseMessages,
            ]),
            ...steeringMessages,
          ];

          const prepareStepResult = await prepareStep?.({
            model,
            steps: recordedSteps,
            stepNumber: recordedSteps.length,
            instructions: instructionsForNextStep,
            initialInstructions: initialPrompt.instructions,
            messages: stepInputMessages,
            initialMessages,
            responseMessages: accumulatedResponseMessages,
            ...(steeringMessages.length > 0
              ? { experimental_steeringMessages: steeringMessages }
              : {}),
            toolsContext,
            runtimeContext,
            experimental_sandbox: sandbox,
          });

          const stepSandbox =
            prepareStepResult?.experimental_sandbox ?? sandbox;

          runtimeContext = prepareStepResult?.runtimeContext ?? runtimeContext;
          toolsContext = prepareStepResult?.toolsContext ?? toolsContext;

          const stepModel = resolveLanguageModel(
            prepareStepResult?.model ?? model,
            onWarning,
          );
          currentStepModel = stepModel;

          const stepActiveToolsSetting =
            prepareStepResult?.activeTools ?? activeTools;
          const stepActiveTools = filterActiveTools({
            tools,
            activeTools: stepActiveToolsSetting,
          });
          const {
            executionTools,
            modelTools: stepModelTools,
            toolCallerMessages,
          } = prepareToolsForToolCallers({
            tools: prepareToolSearch(stepActiveTools, {
              toolsContext,
              experimental_sandbox: stepSandbox,
            }),
            toolCallers: resolvedToolCallers,
          });
          const stepToolOrder = prepareStepResult?.toolOrder ?? toolOrder;

          const stepTools = await prepareTools({
            tools: stepModelTools as ActiveToolSubset<
              TOOLS,
              ActiveTools<NoInfer<TOOLS>>
            >,
            toolOrder: stepToolOrder as ToolOrder<
              ActiveToolSubset<TOOLS, ActiveTools<NoInfer<TOOLS>>>
            >,
            // active tools context is a subset of the tools context, so we can cast to the unknown type
            toolsContext: toolsContext as unknown as InferToolSetContext<
              ActiveToolSubset<TOOLS, ActiveTools<NoInfer<TOOLS>>>
            >,
            experimental_sandbox: stepSandbox,
          });

          const initialRawToolChoice =
            prepareStepResult?.toolChoice ?? toolChoice;
          const stepToolChoice = prepareToolChoice({
            toolChoice: initialRawToolChoice,
          });
          const stepExecutionTools =
            stepToolChoice.type === 'none' ? undefined : executionTools;

          // The messages array of a step is created for that step.
          // `prepareStep` can return the same array for several steps or
          // calls, so its messages are copied. Tool approval functions can
          // then tell the tool calls of one response from the tool calls of
          // another response by the array they receive.
          const initialBaseMessages =
            prepareStepResult?.messages != null
              ? [...prepareStepResult.messages]
              : stepInputMessages;
          const stepMessages = appendToolCallerMessages({
            messages: initialBaseMessages,
            toolCallerMessages,
          });
          currentStepMessages = stepMessages;

          // steering messages are delivered when they are in the messages that
          // are sent to the model after prepareStep:
          const deliveredSteeringMessages =
            steeringRun?.resolveTakenMessages({
              stepNumber: currentStep,
              sentMessages: stepMessages,
            }) ?? [];
          currentStepSteeringMessages = [
            ...(redo?.deliveredSteeringMessages ?? []),
            ...deliveredSteeringMessages.map(({ message }) => message),
          ];

          // delivered steering messages are streamed before the step output:
          if (deliveredSteeringMessages.length > 0) {
            self.addStream(
              new ReadableStream<InternalTextStreamPart<TOOLS>>({
                start(controller) {
                  for (const { id, message } of deliveredSteeringMessages) {
                    controller.enqueue({
                      type: 'steering-message',
                      id,
                      message,
                      stepNumber: currentStep,
                    });
                  }
                  controller.close();
                },
              }),
            );
          }
          const stepInstructions =
            prepareStepResult?.instructions ??
            prepareStepResult?.system ??
            instructionsForNextStep;
          instructionsForNextStep = stepInstructions;

          const stepProviderOptions = mergeObjects(
            providerOptions,
            prepareStepResult?.providerOptions,
          );

          const stepCallSettings = prepareStepCallSettings({
            callSettings,
            stepSettings: prepareStepResult,
          });

          const stepStartTimestampMs = now();
          let attemptStartTimestampMs = stepStartTimestampMs;
          let attemptDelayMs = 0;
          const attempts: Array<RetryAttempt> = [];

          let attemptState: StepAttemptState<TOOLS> = {
            model: stepModel,
            instructions: stepInstructions,
            baseMessages: initialBaseMessages,
            messages: stepMessages,
            activeTools: stepActiveToolsSetting,
            allExecutionTools: executionTools,
            executionTools: stepExecutionTools,
            modelTools: stepModelTools,
            toolCallerMessages,
            tools: stepTools,
            toolOrder: stepToolOrder,
            rawToolChoice: initialRawToolChoice,
            toolChoice: stepToolChoice,
            providerOptions: stepProviderOptions,
            callSettings: stepCallSettings,
          };

          const { retry } = prepareRetries({ maxRetries, abortSignal });
          const stepStart = redo?.stepStart ?? {
            notified: false,
            enqueued: false,
          };
          const interruptController =
            steeringRun == null ? undefined : new AbortController();
          const interruptRequested =
            interruptController == null
              ? undefined
              : new Promise<'interrupted'>(resolve => {
                  interruptController.signal.addEventListener(
                    'abort',
                    () => resolve('interrupted'),
                    { once: true },
                  );
                });
          const stopWatchingInterrupt =
            steeringRun?.watchInterrupt(() => interruptController?.abort()) ??
            (() => {});
          // A caller abort or a timeout wins over an interrupt: the run ends
          // instead of making the model call again.
          const isInterrupted = () =>
            interruptController?.signal.aborted === true &&
            abortSignal?.aborted !== true;
          const modelCallAbortSignal = mergeAbortSignals(
            abortSignal,
            interruptController?.signal,
          );
          const redoStep = () => {
            // the redo adds its own listener for the step timeout that it
            // takes over:
            abortSignal?.removeEventListener('abort', cleanupStepTimeouts);
            clearModelOutputTimeouts();

            return streamStep({
              currentStep,
              usage,
              redo: {
                steeringMessages,
                deliveredSteeringMessages: currentStepSteeringMessages,
                stepStart,
                stepTimeoutId,
                stepTracingChannelContext,
                stepStartState,
              },
            });
          };
          let interruptWindowClosed = false;
          let attemptInterrupted = false;

          const streamSingleAttempt = (
            callAbortSignal: AbortSignal | undefined,
          ) =>
            streamLanguageModelCall({
              model: attemptState.model,
              tools: attemptState.modelTools as TOOLS,
              toolOrder: attemptState.toolOrder,
              toolChoice: attemptState.rawToolChoice,
              instructions: attemptState.instructions,
              messages: attemptState.messages,
              allowSystemInMessages,
              repairToolCall,
              refineToolInput,
              abortSignal: callAbortSignal,
              headers,
              includeRawChunks: include.rawChunks,
              providerOptions: attemptState.providerOptions,
              download,
              output,
              callId,
              executeLanguageModelCallInTelemetryContext:
                telemetryDispatcher.executeLanguageModelCall,
              toolsContext,
              experimental_sandbox: stepSandbox,
              onLanguageModelCallStart: filterNullable(
                onLanguageModelCallStart,
                telemetryDispatcher.onLanguageModelCallStart,
              ),
              onLanguageModelCallEnd: filterNullable(
                onLanguageModelCallEnd,
                telemetryDispatcher.onLanguageModelCallEnd as
                  | undefined
                  | OnLanguageModelCallEndCallback<TOOLS>,
              ),
              onStart: async ({ promptMessages, promptWarnings }) => {
                recordedPromptWarnings = promptWarnings;
                // retries convert the prompt again, log its warnings once per step:
                if (!stepStart.notified && promptWarnings.length > 0) {
                  logCallWarnings({ warnings: promptWarnings });
                }

                if (stepStart.notified) {
                  return;
                }
                stepStart.notified = true;

                const stepStartEvent = {
                  callId,
                  provider: attemptState.model.provider,
                  modelId: attemptState.model.modelId,
                  stepNumber: recordedSteps.length,
                  instructions: attemptState.instructions,
                  messages: attemptState.messages,
                  tools,
                  toolChoice: attemptState.rawToolChoice,
                  activeTools: attemptState.activeTools,
                  toolOrder: attemptState.toolOrder,
                  steps: [...recordedSteps],
                  providerOptions: attemptState.providerOptions,
                  runtimeContext,
                  toolsContext,
                  output,
                  promptMessages,
                  stepTools: attemptState.tools,
                  stepToolChoice: attemptState.toolChoice,
                };
                await notify({
                  event: stepStartEvent,
                  callbacks: [onStepStart, telemetryDispatcher.onStepStart],
                });

                openStep = { event: stepStartEvent };
              },
              _internal: {
                now,
                collectContent: retention.collectContent,
              },
              ...attemptState.callSettings,
            });

          const callLanguageModel = (
            callAbortSignal: AbortSignal | undefined = modelCallAbortSignal,
          ) =>
            runInStepTracingChannelContext(async () => {
              if (prepareRetry == null) {
                return retry(() => streamSingleAttempt(callAbortSignal));
              }

              while (true) {
                try {
                  return await streamSingleAttempt(callAbortSignal);
                } catch (error) {
                  if (!interruptWindowClosed && isInterrupted()) {
                    throw error;
                  }

                  const decision = await evaluatePrepareRetry({
                    prepareRetry,
                    maxRetries,
                    error,
                    errorSource: 'request',
                    attemptModel: attemptState.model,
                    attemptMessages: attemptState.messages,
                    attemptDelayMs,
                    attemptStartMs: attemptStartTimestampMs,
                    stepStartTimestampMs,
                    attempts,
                    stepNumber: currentStep,
                    steps: recordedSteps,
                    runtimeContext,
                    now,
                    abortSignal: callAbortSignal,
                  });

                  if (!decision.shouldRetry) {
                    throw decision.terminalError;
                  }

                  await waitForRetryDelay({
                    delayMs: decision.delayMs,
                    abortSignal: callAbortSignal,
                  });

                  attemptState = await applyRetryOverrides({
                    current: attemptState,
                    overrides: decision.overrides,
                    tools,
                    toolsContext,
                    stepSandbox,
                    resolvedToolCallers,
                    prepareToolSearch,
                    onWarning,
                  });

                  attemptDelayMs = decision.delayMs;
                  attemptStartTimestampMs = now();
                }
              }
            });

          let initialLanguageModelCall: Awaited<
            ReturnType<typeof callLanguageModel>
          >;
          try {
            initialLanguageModelCall = await callLanguageModel();
          } catch (error) {
            if (!isInterrupted()) {
              stopWatchingInterrupt();
              throw error;
            }
            await redoStep();
            return;
          }
          currentStepModel = attemptState.model;
          currentStepMessages = attemptState.messages;
          let request = initialLanguageModelCall.request;
          let response = initialLanguageModelCall.response;
          let languageModelStreamReader =
            initialLanguageModelCall.stream.getReader();
          let automaticStreamRetryCount = 0;
          let callbackStreamRetryCount = 0;
          const streamRetryAbortController = new AbortController();
          // the retry wait ends on a caller abort, a steering interrupt, or
          // when the consumer cancels the stream:
          const streamRetryAbortSignal = mergeAbortSignals(
            modelCallAbortSignal,
            streamRetryAbortController.signal,
          );
          let bufferedAttemptParts: LanguageModelStreamPart<TOOLS>[] = [];
          const openTextParts = new Set<string>();
          const openReasoningParts = new Set<string>();
          let enqueueStreamRetryAttemptBoundary = false;
          const shouldBufferToolParts =
            streamRetries > 0 ||
            canRetryStreamViaOnError ||
            (prepareRetry != null && maxRetries > 0);

          const languageModelStream = new ReadableStream<
            LanguageModelStreamPart<TOOLS> | StreamRetryAttemptBoundaryPart
          >({
            async pull(controller) {
              const enqueueAttemptPart = (
                part: LanguageModelStreamPart<TOOLS>,
              ) => {
                switch (part.type) {
                  case 'text-start':
                    openTextParts.add(part.id);
                    break;
                  case 'text-end':
                    openTextParts.delete(part.id);
                    break;
                  case 'reasoning-start':
                    openReasoningParts.add(part.id);
                    break;
                  case 'reasoning-end':
                    openReasoningParts.delete(part.id);
                    break;
                }

                controller.enqueue(part);
              };

              const flushBufferedAttemptParts = () => {
                for (const part of bufferedAttemptParts) {
                  enqueueAttemptPart(part);
                }
                bufferedAttemptParts = [];
              };

              const closeOpenAttemptParts = () => {
                for (const id of openTextParts) {
                  controller.enqueue({ type: 'text-end', id });
                }
                openTextParts.clear();

                for (const id of openReasoningParts) {
                  controller.enqueue({ type: 'reasoning-end', id });
                }
                openReasoningParts.clear();
              };

              const interruptAttempt = async () => {
                await languageModelStreamReader.cancel().catch(() => {});
                bufferedAttemptParts = [];
                closeOpenAttemptParts();
                clearModelOutputTimeouts();
                attemptInterrupted = true;
                controller.close();
              };

              while (true) {
                let result:
                  | ReadableStreamReadResult<LanguageModelStreamPart<TOOLS>>
                  | 'interrupted';
                try {
                  if (interruptRequested == null || interruptWindowClosed) {
                    result = await languageModelStreamReader.read();
                  } else {
                    result = await Promise.race([
                      languageModelStreamReader.read(),
                      interruptRequested,
                    ]);
                  }
                } catch (error) {
                  if (!interruptWindowClosed && isInterrupted()) {
                    await interruptAttempt();
                    return;
                  }
                  stopWatchingInterrupt();
                  clearModelOutputTimeouts();
                  throw error;
                }

                if (
                  result === 'interrupted' ||
                  (!interruptWindowClosed && isInterrupted())
                ) {
                  await interruptAttempt();
                  return;
                }

                const { done, value } = result;

                // The model call can only be interrupted until it produces
                // output. A tool input start is not an output chunk, but it
                // ends the window as well because the UI already shows a
                // pending tool call for it.
                if (
                  !interruptWindowClosed &&
                  (done ||
                    value.type === 'model-call-end' ||
                    value.type === 'tool-input-start' ||
                    isOutputChunk(value))
                ) {
                  interruptWindowClosed = true;
                  stopWatchingInterrupt();
                }

                if (enqueueStreamRetryAttemptBoundary) {
                  controller.enqueue(
                    createStreamRetryAttemptBoundaryPart({
                      warnings:
                        !done && value.type === 'model-call-start'
                          ? value.warnings
                          : [],
                      ...(prepareRetry != null
                        ? {
                            hasExecutionTools: true,
                            executionTools: attemptState.executionTools,
                            messages: attemptState.messages,
                            model: attemptState.model,
                          }
                        : {}),
                    }),
                  );
                  enqueueStreamRetryAttemptBoundary = false;
                }

                if (done) {
                  clearModelOutputTimeouts();
                  flushBufferedAttemptParts();
                  controller.close();
                  return;
                }

                const isToolPart =
                  value.type === 'tool-input-start' ||
                  value.type === 'tool-input-delta' ||
                  value.type === 'tool-input-end' ||
                  value.type === 'tool-call' ||
                  value.type === 'tool-approval-request' ||
                  value.type === 'tool-approval-response' ||
                  value.type === 'tool-result' ||
                  value.type === 'tool-error';

                if (value.type === 'model-call-end') {
                  clearModelOutputTimeouts();
                  flushBufferedAttemptParts();
                  enqueueAttemptPart(value);
                  return;
                }

                // Observe model output before buffering and tool processing.
                // Replaying buffered parts must not re-arm finished timers.
                if (isOutputChunk(value)) {
                  clearFirstChunkTimeout();
                  resetChunkTimeout();
                }

                if (
                  shouldBufferToolParts &&
                  value.type !== 'error' &&
                  value.type !== 'ping' &&
                  (isToolPart || bufferedAttemptParts.length > 0)
                ) {
                  bufferedAttemptParts.push(value);
                  continue;
                }

                if (value.type !== 'error') {
                  enqueueAttemptPart(value);
                  return;
                }

                clearModelOutputTimeouts();
                await notify({
                  event: { chunk: value },
                  callbacks: onChunk,
                });
                const error = wrapGatewayError(value.error);
                const isToolChoiceViolation =
                  ToolChoiceViolationError.isInstance(error);
                let onErrorResult: unknown;
                try {
                  onErrorResult = await onError({ error });
                } catch {}

                if (prepareRetry != null) {
                  if (isToolChoiceViolation) {
                    flushBufferedAttemptParts();
                    errorsHandledForStreamRetry.add(value.error);
                    controller.enqueue(value);
                    return;
                  }

                  let decision: Awaited<
                    ReturnType<
                      typeof evaluatePrepareRetry<TOOLS, RUNTIME_CONTEXT>
                    >
                  >;
                  try {
                    decision = await evaluatePrepareRetry({
                      prepareRetry,
                      maxRetries,
                      error,
                      errorSource: 'stream',
                      responseHeaders: response?.headers,
                      attemptModel: attemptState.model,
                      attemptMessages: attemptState.messages,
                      attemptDelayMs,
                      attemptStartMs: attemptStartTimestampMs,
                      stepStartTimestampMs,
                      attempts,
                      stepNumber: currentStep,
                      steps: recordedSteps,
                      runtimeContext,
                      now,
                      abortSignal: streamRetryAbortSignal,
                    });
                  } catch (retryError) {
                    if (streamRetryAbortController.signal.aborted) {
                      return;
                    }
                    controller.enqueue({
                      type: 'error',
                      error: retryError,
                    });
                    controller.close();
                    return;
                  }

                  if (!decision.shouldRetry) {
                    flushBufferedAttemptParts();
                    const terminalChunk =
                      decision.terminalError === error
                        ? value
                        : { ...value, error: decision.terminalError };
                    errorsHandledForStreamRetry.add(terminalChunk.error);
                    controller.enqueue(terminalChunk);
                    return;
                  }

                  await languageModelStreamReader.cancel(error);
                  bufferedAttemptParts = [];
                  closeOpenAttemptParts();

                  let retryLanguageModelCall: Awaited<
                    ReturnType<typeof callLanguageModel>
                  >;
                  try {
                    await waitForRetryDelay({
                      delayMs: decision.delayMs,
                      abortSignal: streamRetryAbortSignal,
                    });
                    streamRetryAbortSignal?.throwIfAborted();
                    attemptState = await applyRetryOverrides({
                      current: attemptState,
                      overrides: decision.overrides,
                      tools,
                      toolsContext,
                      stepSandbox,
                      resolvedToolCallers,
                      prepareToolSearch,
                      onWarning,
                    });
                    attemptDelayMs = decision.delayMs;
                    attemptStartTimestampMs = now();
                    retryLanguageModelCall = await callLanguageModel(
                      streamRetryAbortSignal,
                    );
                  } catch (retryError) {
                    if (streamRetryAbortController.signal.aborted) {
                      return;
                    }
                    if (!interruptWindowClosed && isInterrupted()) {
                      await interruptAttempt();
                      return;
                    }
                    controller.enqueue({
                      type: 'error',
                      error: retryError,
                    });
                    controller.close();
                    return;
                  }
                  request = retryLanguageModelCall.request;
                  response = retryLanguageModelCall.response;
                  languageModelStreamReader =
                    retryLanguageModelCall.stream.getReader();
                  startFirstChunkTimeout();
                  enqueueStreamRetryAttemptBoundary = true;
                  continue;
                }

                const callbackRequestedRetry =
                  canRetryStreamViaOnError &&
                  typeof onErrorResult === 'object' &&
                  onErrorResult != null &&
                  'retry' in onErrorResult &&
                  onErrorResult.retry === true;
                const automaticRetry =
                  !isToolChoiceViolation &&
                  automaticStreamRetryCount < streamRetries;
                const callbackRetry =
                  !isToolChoiceViolation &&
                  !automaticRetry &&
                  callbackRequestedRetry &&
                  callbackStreamRetryCount < 1;

                if (!automaticRetry && !callbackRetry) {
                  flushBufferedAttemptParts();
                  errorsHandledForStreamRetry.add(value.error);
                  controller.enqueue(value);
                  return;
                }

                if (automaticRetry) {
                  automaticStreamRetryCount++;
                } else {
                  callbackStreamRetryCount++;
                }

                await languageModelStreamReader.cancel(error);
                bufferedAttemptParts = [];
                closeOpenAttemptParts();

                let retryLanguageModelCall: Awaited<
                  ReturnType<typeof callLanguageModel>
                >;
                try {
                  await delay(
                    getRetryDelayInMs({
                      error,
                      responseHeaders: response?.headers,
                      exponentialBackoffDelay:
                        2000 *
                        2 **
                          (automaticStreamRetryCount +
                            callbackStreamRetryCount -
                            1),
                    }),
                    { abortSignal: streamRetryAbortSignal },
                  );
                  streamRetryAbortSignal?.throwIfAborted();
                  retryLanguageModelCall = await callLanguageModel();
                } catch (retryError) {
                  if (streamRetryAbortController.signal.aborted) {
                    return;
                  }
                  if (!interruptWindowClosed && isInterrupted()) {
                    await interruptAttempt();
                    return;
                  }
                  controller.enqueue({
                    type: 'error',
                    error: retryError,
                  });
                  controller.close();
                  return;
                }
                request = retryLanguageModelCall.request;
                response = retryLanguageModelCall.response;
                languageModelStreamReader =
                  retryLanguageModelCall.stream.getReader();
                startFirstChunkTimeout();
                enqueueStreamRetryAttemptBoundary = true;
              }
            },
            cancel(reason) {
              streamRetryAbortController.abort(reason);
              clearModelOutputTimeouts();
              return languageModelStreamReader.cancel(reason);
            },
          });

          startFirstChunkTimeout();

          const streamAfterToolCallbackInvocation =
            invokeToolCallbacksFromStream({
              stream: languageModelStream,
              tools: attemptState.executionTools as TOOLS,
              allowDynamicTools: prepareRetry != null,
              stepInputMessages: attemptState.messages,
              abortSignal,
              toolsContext,
            });

          // Create child spans under the current step context.
          const runInTracingChannelSpanInStep =
            telemetryDispatcher.runInTracingChannelSpan == null
              ? undefined
              : <T>(
                  options: Parameters<
                    NonNullable<TelemetryDispatcher['runInTracingChannelSpan']>
                  >[0] & {
                    execute: () => PromiseLike<T>;
                  },
                ) =>
                  runInStepTracingChannelContext(() =>
                    telemetryDispatcher.runInTracingChannelSpan!(options),
                  );

          const streamWithToolResults = executeToolsFromStream({
            stream: streamAfterToolCallbackInvocation,
            tools: attemptState.executionTools as TOOLS,
            callId,
            messages: attemptState.messages,
            abortSignal,
            timeout,
            experimental_sandbox: stepSandbox,
            toolsContext,
            toolApproval,
            runtimeContext,
            toolApprovalSecret: experimental_toolApprovalSecret,
            generateId,

            // the callbacks need to be passed down and handled by executeToolCall
            // to guarantee that the onToolExecutionStart callback is invoked before the tool execute function
            onToolExecutionStart: filterNullable(
              onToolExecutionStart,
              telemetryDispatcher.onToolExecutionStart,
            ),
            onToolExecutionEnd: filterNullable(
              onToolExecutionEnd,
              telemetryDispatcher.onToolExecutionEnd,
            ),

            executeToolInTelemetryContext: telemetryDispatcher.executeTool,
            runInTracingChannelSpan: runInTracingChannelSpanInStep,
            toolCallConcurrency,
          });

          // Conditionally include request.body based on include settings.
          // Large payloads (e.g., base64-encoded images) can cause memory issues.
          const getStepRequest = (): LanguageModelRequestMetadata => ({
            ...request,
            body: include.requestBody ? request?.body : undefined,
            messages: include.requestMessages
              ? cloneModelMessages(attemptState.messages)
              : undefined,
          });
          recordedRequestMessages = getStepRequest().messages ?? [];

          const stepToolCalls: TypedToolCall<TOOLS>[] = [];
          const stepToolOutputs: ToolOutput<TOOLS>[] = [];
          const stepToolApprovalResponses: ToolApprovalResponse[] = [];
          let warnings: SharedV4Warning[] | undefined;

          let stepFinishReason: FinishReason = 'other';
          let stepRawFinishReason: string | undefined;

          // terminal chunk = 'model-call-end' or 'error'; absence on stream
          // end means the model stream is incomplete:
          let hasReceivedTerminalChunk = false;

          // output chunk = any content chunk (text, tool calls, etc.);
          // used to distinguish empty incomplete streams from partial results:
          let hasReceivedOutputChunk = false;

          let stepUsage: LanguageModelUsage = createNullLanguageModelUsage();
          let stepProviderMetadata: ProviderMetadata | undefined;
          let stepFirstChunk = true;
          const createModelCallPerformance = (): Omit<
            StepResultPerformance,
            'stepTimeMs' | 'toolExecutionMs'
          > => ({
            responseTimeMs: 0,
            effectiveOutputTokensPerSecond: 0,
            outputTokensPerSecond: undefined,
            inputTokensPerSecond: undefined,
            effectiveTotalTokensPerSecond: 0,
            timeToFirstOutputMs: undefined,
            timeBetweenOutputChunksMs: undefined,
          });
          let modelCallPerformance = createModelCallPerformance();
          const toolExecutionMs: Record<string, number> = {};
          const createStepResponse = (
            modelId = attemptState.model.modelId,
          ) => ({
            id: generateId(),
            timestamp: new Date(),
            modelId,
          });
          let stepResponse: {
            id: string;
            timestamp: Date;
            modelId: string;
          } = createStepResponse();

          // maps provider-assigned IDs to stream-unique IDs for the text and
          // reasoning parts that are active in this step
          const textPartIds = new Map<string, string>();
          const reasoningPartIds = new Map<string, string>();

          const enqueueStepPart = (
            controller: TransformStreamDefaultController<
              InternalTextStreamPart<TOOLS>
            >,
            part: TextStreamPart<TOOLS>,
          ) => {
            controller.enqueue(part);
          };

          self.addStream(
            streamWithToolResults.pipeThrough(
              new TransformStream<
                ExecuteToolsStreamPart<TOOLS>,
                InternalTextStreamPart<TOOLS>
              >({
                async transform(chunk, controller): Promise<void> {
                  if (isStreamRetryAttemptBoundaryPart(chunk)) {
                    warnings = chunk.warnings;
                    stepFinishReason = 'other';
                    stepRawFinishReason = undefined;
                    hasReceivedTerminalChunk = false;
                    hasReceivedOutputChunk = false;
                    stepUsage = createNullLanguageModelUsage();
                    stepProviderMetadata = undefined;
                    modelCallPerformance = createModelCallPerformance();
                    stepResponse = createStepResponse(chunk.model?.modelId);
                    textPartIds.clear();
                    reasoningPartIds.clear();

                    controller.enqueue({
                      [streamRetryBoundarySymbol]: {
                        request: getStepRequest(),
                        warnings,
                        ...(chunk.model !== undefined
                          ? { model: chunk.model }
                          : {}),
                        ...(chunk.messages !== undefined
                          ? { messages: chunk.messages }
                          : {}),
                      } satisfies StreamRetryBoundaryMetadata,
                    });
                    return;
                  }

                  if (chunk.type === 'model-call-start') {
                    warnings = chunk.warnings;
                    return; // stream start chunks are sent immediately and do not count as first chunk
                  }

                  if (stepFirstChunk) {
                    stepFirstChunk = false;

                    // Step start:
                    const stepStartMetadata = {
                      request: getStepRequest(),
                      warnings: warnings ?? [],
                    } satisfies StreamRetryBoundaryMetadata;
                    if (!stepStart.enqueued) {
                      stepStart.enqueued = true;
                      enqueueStepPart(controller, {
                        type: 'start-step',
                        ...stepStartMetadata,
                      });
                    } else {
                      // The cancelled model call already sent the start-step
                      // part of this step. The boundary replaces what the step
                      // recorded for it, e.g. its request and warnings.
                      controller.enqueue({
                        [streamRetryBoundarySymbol]: stepStartMetadata,
                      });
                    }
                  }

                  const chunkType = chunk.type;

                  if (isOutputChunk(chunk)) {
                    hasReceivedOutputChunk = true;
                  }

                  switch (chunkType) {
                    case 'file':
                    case 'custom':
                    case 'source':
                    case 'reasoning-file':
                    case 'tool-input-start':
                    case 'tool-input-end':
                    case 'tool-input-delta':
                    case 'tool-approval-request':
                    case 'ping':
                    case 'tool-output-denied': {
                      enqueueStepPart(controller, chunk);
                      break;
                    }

                    case 'text-start': {
                      const id = reserveTextPartId(chunk.id);
                      textPartIds.set(chunk.id, id);
                      enqueueStepPart(controller, { ...chunk, id });
                      break;
                    }

                    case 'text-delta': {
                      if (
                        chunk.text.length > 0 ||
                        chunk.providerMetadata != null
                      ) {
                        enqueueStepPart(controller, {
                          ...chunk,
                          id: textPartIds.get(chunk.id) ?? chunk.id,
                        });
                      }
                      break;
                    }

                    case 'text-end': {
                      enqueueStepPart(controller, {
                        ...chunk,
                        id: textPartIds.get(chunk.id) ?? chunk.id,
                      });
                      textPartIds.delete(chunk.id);
                      break;
                    }

                    case 'reasoning-start': {
                      const id = reserveReasoningPartId(chunk.id);
                      reasoningPartIds.set(chunk.id, id);
                      enqueueStepPart(controller, { ...chunk, id });
                      break;
                    }

                    case 'reasoning-delta': {
                      enqueueStepPart(controller, {
                        ...chunk,
                        id: reasoningPartIds.get(chunk.id) ?? chunk.id,
                      });
                      break;
                    }

                    case 'reasoning-end': {
                      enqueueStepPart(controller, {
                        ...chunk,
                        id: reasoningPartIds.get(chunk.id) ?? chunk.id,
                      });
                      reasoningPartIds.delete(chunk.id);
                      break;
                    }

                    case 'tool-call': {
                      enqueueStepPart(controller, chunk);
                      // store tool calls for onEnd callback and toolCalls promise:
                      stepToolCalls.push(chunk);
                      break;
                    }

                    case 'tool-approval-response': {
                      enqueueStepPart(controller, chunk);
                      stepToolApprovalResponses.push(chunk);
                      break;
                    }

                    case 'tool-result': {
                      enqueueStepPart(controller, chunk);

                      if (!chunk.preliminary) {
                        stepToolOutputs.push(chunk);
                      }

                      break;
                    }

                    case 'tool-error': {
                      enqueueStepPart(controller, chunk);
                      stepToolOutputs.push(chunk);
                      break;
                    }

                    case 'tool-execution-end': {
                      toolExecutionMs[chunk.toolCallId] = chunk.toolExecutionMs;
                      break;
                    }

                    case 'model-call-response-metadata': {
                      stepResponse = {
                        id: chunk.id ?? stepResponse.id,
                        timestamp: chunk.timestamp ?? stepResponse.timestamp,
                        modelId: chunk.modelId ?? stepResponse.modelId,
                      };
                      break;
                    }

                    case 'model-call-end': {
                      hasReceivedTerminalChunk = true;

                      // Note: tool executions might not be finished yet when the finish event is emitted.
                      // store usage and finish reason for promises and onEnd callback:
                      stepUsage = chunk.usage;
                      stepFinishReason = chunk.finishReason;
                      stepRawFinishReason = chunk.rawFinishReason;
                      stepProviderMetadata = chunk.providerMetadata;
                      modelCallPerformance = chunk.performance;

                      break;
                    }

                    case 'error': {
                      hasReceivedTerminalChunk = true;
                      enqueueStepPart(controller, chunk);
                      stepFinishReason = 'error';
                      break;
                    }

                    case 'raw': {
                      if (include.rawChunks) {
                        enqueueStepPart(controller, chunk);
                      }
                      break;
                    }

                    default: {
                      const exhaustiveCheck: never = chunkType;
                      throw new Error(`Unknown chunk type: ${exhaustiveCheck}`);
                    }
                  }
                },

                // invoke onEnd callback and resolve toolResults promise when the stream is about to close:
                async flush(controller) {
                  stopWatchingInterrupt();

                  // starts the stream that follows this one: the redo of the
                  // step or the next step
                  const startFollowingStream = async (
                    start: () => Promise<void>,
                  ) => {
                    try {
                      await runInStreamTextTracingChannelContext(start);
                    } catch (error) {
                      steeringRun?.end('error');
                      enqueueStepPart(controller, { type: 'error', error });
                      self.closeStream();
                    }
                  };

                  // the step is not finished, its model call is made again:
                  if (attemptInterrupted) {
                    await startFollowingStream(redoStep);
                    return;
                  }

                  // emit an error when an incomplete model stream produced no
                  // output instead of recording an empty step. incomplete
                  // streams with partial output retain the partial result:
                  if (!hasReceivedTerminalChunk && !hasReceivedOutputChunk) {
                    enqueueStepPart(controller, {
                      type: 'error',
                      error: new NoOutputGeneratedError({
                        message:
                          'No output generated. The model stream ended without a finish chunk.',
                      }),
                    });

                    cleanupStepTimeouts();
                    self.closeStream();
                    return;
                  }

                  const stepTimeMs = now() - stepStartTimestampMs;

                  const finishStepPart: TextStreamPart<TOOLS> = {
                    type: 'finish-step',
                    finishReason: stepFinishReason,
                    rawFinishReason: stepRawFinishReason,
                    usage: stepUsage,
                    performance: {
                      stepTimeMs,
                      toolExecutionMs,
                      ...modelCallPerformance,
                    },
                    providerMetadata: stepProviderMetadata,
                    response: {
                      ...stepResponse,
                      headers: response?.headers,
                    },
                  };

                  enqueueStepPart(controller, finishStepPart);

                  const combinedUsage = addLanguageModelUsage(usage, stepUsage);

                  // wait for the step to be fully processed by the event processor
                  // to ensure that the recorded steps are complete:
                  await stepFinish.promise;

                  const clientToolCalls = stepToolCalls.filter(
                    toolCall => toolCall.providerExecuted !== true,
                  );
                  const clientToolOutputs = stepToolOutputs.filter(
                    toolOutput => toolOutput.providerExecuted !== true,
                  );
                  const deniedToolApprovalResponses =
                    stepToolApprovalResponses.filter(
                      toolApprovalResponse =>
                        toolApprovalResponse.approved === false,
                    );

                  // Track provider-executed tool calls that support deferred results.
                  // In programmatic tool calling, a server tool (e.g., code_execution) may
                  // trigger a client tool, and the server tool's result is deferred until
                  // the client tool's result is sent back.
                  for (const toolCall of stepToolCalls) {
                    if (toolCall.providerExecuted !== true) continue;
                    const tool = getOwn(
                      attemptState.executionTools,
                      toolCall.toolName,
                    );
                    if (
                      tool?.type === 'provider' &&
                      tool.supportsDeferredResults
                    ) {
                      // Check if this tool call already has a result in the current step
                      const hasResultInStep = stepToolOutputs.some(
                        output =>
                          (output.type === 'tool-result' ||
                            output.type === 'tool-error') &&
                          output.toolCallId === toolCall.toolCallId,
                      );
                      if (!hasResultInStep) {
                        pendingDeferredToolCalls.set(toolCall.toolCallId, {
                          toolName: toolCall.toolName,
                        });
                      }
                    }
                  }

                  // Mark deferred tool calls as resolved when we receive their results
                  for (const output of stepToolOutputs) {
                    if (
                      output.type === 'tool-result' ||
                      output.type === 'tool-error'
                    ) {
                      pendingDeferredToolCalls.delete(output.toolCallId);
                    }
                  }

                  // Clear this step's timeouts before the next step is started.
                  cleanupStepTimeouts();

                  // why waiting steering messages are not delivered when
                  // the stream ends:
                  let steeringEndReason: SteeringNotDeliveredReason =
                    'finished';
                  let stoppedBy: StoppedBy = 'model';

                  const shouldStartNextStep = async () => {
                    if (stepFinishReason === 'interrupted') {
                      return false;
                    }

                    // Continue only after all client tool calls have been executed or denied:
                    if (
                      clientToolCalls.length !==
                      clientToolOutputs.length +
                        deniedToolApprovalResponses.length
                    ) {
                      steeringEndReason = 'waiting-for-tool-results';
                      stoppedBy = getPendingToolCallStoppedBy(
                        recordedSteps[recordedSteps.length - 1],
                      );
                      return false;
                    }

                    // Continue if there are client results, pending deferred
                    // provider results, or steering messages:
                    if (
                      clientToolCalls.length === 0 &&
                      pendingDeferredToolCalls.size === 0
                    ) {
                      // queued messages wait for a task that was not cut off:
                      const isTruncated =
                        stepFinishReason === 'length' ||
                        stepFinishReason === 'content-filter';

                      if (
                        !steeringRun?.hasPendingMessages() &&
                        (isTruncated || !steeringRun?.promoteQueuedMessage())
                      ) {
                        stoppedBy = getModelStoppedBy(
                          recordedSteps[recordedSteps.length - 1],
                        );
                        return false;
                      }

                      // steering messages do not continue a failed step:
                      if (stepFinishReason === 'error') {
                        steeringEndReason = 'error';
                        return false;
                      }
                    }

                    // continue until a stop condition is met:
                    if (
                      await isStopConditionMet({
                        stopConditions,
                        steps: recordedSteps,
                      })
                    ) {
                      steeringEndReason = 'stop-condition';
                      stoppedBy = 'stop-condition';
                      return false;
                    }

                    return true;
                  };

                  if (await shouldStartNextStep()) {
                    await startFollowingStream(() =>
                      streamStep({
                        currentStep: currentStep + 1,
                        usage: combinedUsage,
                      }),
                    );
                  } else {
                    steeringRun?.end(steeringEndReason);

                    enqueueStepPart(controller, {
                      type: 'finish',
                      finishReason: stepFinishReason,
                      rawFinishReason: stepRawFinishReason,
                      stoppedBy,
                      totalUsage: combinedUsage,
                    });

                    self.closeStream(); // close the stitchable stream
                  }
                },
              }),
            ),
            {
              onError: cleanupStepTimeouts,
              onCancel: cleanupStepTimeouts,
            },
          );
        } catch (error) {
          // Setup failed before the stream was registered, so neither the
          // stream's flush nor an abort will clear the timers — clear them here.
          cleanupStepTimeouts();
          throw error;
        }
      }

      await runInStreamTextTracingChannelContext(() =>
        // add the initial stream to the stitchable stream
        streamStep({
          currentStep: 0,
          usage: createNullLanguageModelUsage(),
        }),
      );
    })().catch(async error => {
      steeringRun?.end(abortSignal?.aborted ? 'aborted' : 'error');
      // report the failed step before the call error:
      await notifyStepError(wrapGatewayError(error));
      await telemetryDispatcher.onError?.({ callId, error });
      self._initialResponseMessages.reject(error);
      markPromiseAsHandled(self._initialResponseMessages.promise);

      // add an error stream part and close the streams:
      self.addStream(
        new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'error', error });
            controller.close();
          },
        }),
      );
      self.closeStream();
    });
  }

  get steps() {
    // when any of the promises are accessed, the stream is consumed
    // so it resolves without needing to consume the stream separately
    if (this.retention.replay) this.consumeStream();

    return this._steps.promise;
  }

  get finalStep() {
    return this.steps.then(steps => steps.at(-1)!);
  }

  get content() {
    return this.steps.then(steps => steps.flatMap(step => step.content));
  }

  get warnings() {
    return this.steps.then(steps => steps.flatMap(step => step.warnings ?? []));
  }

  get providerMetadata() {
    return this.finalStep.then(step => step.providerMetadata);
  }

  get text() {
    return this.finalStep.then(step => step.text);
  }

  get reasoningText() {
    return this.finalStep.then(step => step.reasoningText);
  }

  get reasoning() {
    return this.finalStep.then(step =>
      convertToReasoningOutputs(step.reasoning),
    );
  }

  get sources() {
    return this.steps.then(steps => steps.flatMap(step => step.sources));
  }

  get files() {
    return this.steps.then(steps => steps.flatMap(step => step.files));
  }

  get toolCalls() {
    return this.steps.then(steps => steps.flatMap(step => step.toolCalls));
  }

  get staticToolCalls() {
    return this.steps.then(steps =>
      steps.flatMap(step => step.staticToolCalls),
    );
  }

  get dynamicToolCalls() {
    return this.steps.then(steps =>
      steps.flatMap(step => step.dynamicToolCalls),
    );
  }

  get toolResults() {
    return this.steps.then(steps => steps.flatMap(step => step.toolResults));
  }

  get staticToolResults() {
    return this.steps.then(steps =>
      steps.flatMap(step => step.staticToolResults),
    );
  }

  get dynamicToolResults() {
    return this.steps.then(steps =>
      steps.flatMap(step => step.dynamicToolResults),
    );
  }

  get usage() {
    return this.totalUsage;
  }

  get request() {
    return this.finalStep.then(step => step.request);
  }

  get response() {
    return this.finalStep.then(step => step.response);
  }

  get responseMessages() {
    return Promise.all([
      this._initialResponseMessages.promise,
      this.steps,
    ]).then(([initialResponseMessages, steps]) => [
      ...initialResponseMessages,
      ...steps.flatMap(step => step.response.messages),
    ]);
  }

  get totalUsage() {
    // when any of the promises are accessed, the stream is consumed
    // so it resolves without needing to consume the stream separately
    if (this.retention.replay) this.consumeStream();

    return this._totalUsage.promise;
  }

  get finishReason() {
    // when any of the promises are accessed, the stream is consumed
    // so it resolves without needing to consume the stream separately
    if (this.retention.replay) this.consumeStream();

    return this._finishReason.promise;
  }

  get rawFinishReason() {
    // when any of the promises are accessed, the stream is consumed
    // so it resolves without needing to consume the stream separately
    if (this.retention.replay) this.consumeStream();

    return this._rawFinishReason.promise;
  }

  get stoppedBy() {
    // when any of the promises are accessed, the stream is consumed
    // so it resolves without needing to consume the stream separately
    if (this.retention.replay) this.consumeStream();

    return this._stoppedBy.promise;
  }

  /**
   * Split out a new stream from the original stream.
   * The original stream is replaced to allow for further splitting,
   * since we do not know how many times the stream will be split.
   *
   * Note: this leads to buffering the stream content on the server.
   * However, the LLM results are expected to be small enough to not cause issues.
   */
  private teeStream() {
    if (!this.retention.replay) {
      if (this.streamClaimed) {
        throw new AISDKError({
          name: 'AI_StreamAlreadyConsumedError',
          message:
            'This result supports one stream consumer. Choose one stream projection or response helper.',
        });
      }
      this.streamClaimed = true;
      const reader = this.baseStream.getReader();
      const rejectResults = (error: unknown) =>
        this.rejectResultPromises(error);
      return new ReadableStream(
        {
          async pull(controller) {
            try {
              const { done, value } = await reader.read();
              if (done) {
                reader.releaseLock();
                controller.close();
              } else {
                controller.enqueue(value);
              }
            } catch (error) {
              rejectResults(error);
              reader.releaseLock();
              controller.error(error);
            }
          },
          async cancel(reason) {
            rejectResults(
              reason ??
                new DOMException('The stream was cancelled.', 'AbortError'),
            );
            try {
              await reader.cancel(reason);
            } finally {
              reader.releaseLock();
            }
          },
        },
        { highWaterMark: 0 },
      );
    }
    const [stream1, stream2] = this.baseStream.tee();
    this.baseStream = stream2;
    return stream1;
  }

  get textStream(): AsyncIterableStream<string> {
    return this.asIterableStream(toTextStream({ stream: this.stream }));
  }

  private asIterableStream<T>(
    stream: ReadableStream<T>,
  ): AsyncIterableStream<T> {
    return this.retention.replay
      ? createAsyncIterableStream(stream)
      : asAsyncIterableStream(stream);
  }

  get stream(): AsyncIterableStream<TextStreamPart<TOOLS>> {
    return this.asIterableStream(
      this.teeStream().pipeThrough(
        new TransformStream<
          EnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>,
          TextStreamPart<TOOLS>
        >({
          transform({ part }, controller) {
            controller.enqueue(part);
          },
        }),
      ),
    );
  }

  get fullStream(): AsyncIterableStream<TextStreamPart<TOOLS>> {
    return this.stream;
  }

  private rejectResultPromises(error: unknown) {
    this.rejectResultPromise({ delayedPromise: this._finishReason, error });
    this.rejectResultPromise({ delayedPromise: this._rawFinishReason, error });
    this.rejectResultPromise({ delayedPromise: this._stoppedBy, error });
    this.rejectResultPromise({ delayedPromise: this._totalUsage, error });
    this.rejectResultPromise({ delayedPromise: this._steps, error });
    this.rejectResultPromise({
      delayedPromise: this._initialResponseMessages,
      error,
    });
  }

  private rejectResultPromise<T>({
    delayedPromise,
    error,
  }: {
    delayedPromise: DelayedPromise<T>;
    error: unknown;
  }) {
    if (delayedPromise.isPending()) {
      delayedPromise.reject(error);
      markPromiseAsHandled(delayedPromise.promise);
    }
  }

  async consumeStream(options?: ConsumeStreamOptions): Promise<void> {
    // A second consumer must not reject the first consumer's result promises.
    const stream = this.stream;
    try {
      await consumeStream({
        stream,
        onError: error => {
          this.rejectResultPromises(error);
          options?.onError?.(error);
        },
      });
    } catch (error) {
      this.rejectResultPromises(error);
      options?.onError?.(error);
    }
  }

  get experimental_partialOutputStream(): AsyncIterableStream<
    InferPartialOutput<OUTPUT>
  > {
    return this.partialOutputStream;
  }

  get partialOutputStream(): AsyncIterableStream<InferPartialOutput<OUTPUT>> {
    if (!this.retention.replay && this.outputSpecification == null) {
      throw new UnsupportedFunctionalityError({
        functionality:
          'partialOutputStream without an explicit output specification with experimental_streamTextLowMemory',
      });
    }
    return this.asIterableStream(
      this.teeStream().pipeThrough(
        new TransformStream<
          EnrichedStreamPart<TOOLS, InferPartialOutput<OUTPUT>>,
          InferPartialOutput<OUTPUT>
        >({
          transform({ partialOutput }, controller) {
            if (partialOutput !== undefined) {
              controller.enqueue(partialOutput);
            }
          },
        }),
      ),
    );
  }

  get elementStream(): AsyncIterableStream<InferElementOutput<OUTPUT>> {
    const transform = this.outputSpecification?.createElementStreamTransform();

    if (transform == null) {
      throw new UnsupportedFunctionalityError({
        functionality: `element streams in ${
          this.outputSpecification?.name ?? 'text'
        } mode`,
      });
    }

    return this.asIterableStream(this.teeStream().pipeThrough(transform));
  }

  private getOutputPromise(): Promise<InferCompleteOutput<OUTPUT>> {
    if (this.outputPromise == null) {
      this.outputPromise = this.finalStep.then(step => this.parseOutput(step));
    }

    return this.outputPromise;
  }

  private parseOutput(
    step: StepResult<TOOLS, RUNTIME_CONTEXT>,
  ): Promise<InferCompleteOutput<OUTPUT>> {
    const output = this.outputSpecification ?? text();
    return output.parseCompleteOutput(
      { text: step.text },
      {
        response: step.response,
        usage: step.usage,
        finishReason: step.finishReason,
      },
    );
  }

  get output(): Promise<InferCompleteOutput<OUTPUT>> {
    return this.getOutputPromise();
  }

  toUIMessageStream<UI_MESSAGE extends UIMessage>({
    originalMessages,
    generateMessageId,
    onStepEnd,
    onStepFinish,
    onEnd,
    onFinish,
    messageMetadata,
    sendReasoning,
    sendSources,
    sendStart,
    sendFinish,
    onError,
    redactToolErrors,
  }: UIMessageStreamOptions<UI_MESSAGE> = {}): AsyncIterableStream<
    InferUIMessageChunk<UI_MESSAGE>
  > {
    return createAsyncIterableStream(
      toUIMessageStreamHelper({
        stream: this.stream,
        tools: this.tools,
        originalMessages,
        generateMessageId,
        onStepEnd: onStepEnd ?? onStepFinish,
        onEnd: onEnd ?? onFinish,
        messageMetadata,
        sendReasoning,
        sendSources,
        sendStart,
        sendFinish,
        onError,
        redactToolErrors,
      }),
    );
  }

  pipeUIMessageStreamToResponse<UI_MESSAGE extends UIMessage>(
    response: ServerResponse,
    {
      originalMessages,
      generateMessageId,
      onStepEnd,
      onStepFinish,
      onEnd,
      onFinish,
      messageMetadata,
      sendReasoning,
      sendSources,
      sendFinish,
      sendStart,
      onError,
      redactToolErrors,
      ...init
    }: UIMessageStreamResponseInit & UIMessageStreamOptions<UI_MESSAGE> = {},
  ) {
    return pipeUIMessageStreamToResponse({
      response,
      stream: this.toUIMessageStream({
        originalMessages,
        generateMessageId,
        onStepEnd: onStepEnd ?? onStepFinish,
        onEnd: onEnd ?? onFinish,
        messageMetadata,
        sendReasoning,
        sendSources,
        sendFinish,
        sendStart,
        onError,
        redactToolErrors,
      }),
      ...init,
    });
  }

  pipeTextStreamToResponse(response: ServerResponse, init?: ResponseInit) {
    return pipeTextStreamToResponse({
      response,
      stream: this.textStream,
      ...init,
    });
  }

  toUIMessageStreamResponse<UI_MESSAGE extends UIMessage>({
    originalMessages,
    generateMessageId,
    onStepEnd,
    onStepFinish,
    onEnd,
    onFinish,
    messageMetadata,
    sendReasoning,
    sendSources,
    sendFinish,
    sendStart,
    onError,
    redactToolErrors,
    ...init
  }: UIMessageStreamResponseInit &
    UIMessageStreamOptions<UI_MESSAGE> = {}): Response {
    return createUIMessageStreamResponse({
      stream: this.toUIMessageStream({
        originalMessages,
        generateMessageId,
        onStepEnd: onStepEnd ?? onStepFinish,
        onEnd: onEnd ?? onFinish,
        messageMetadata,
        sendReasoning,
        sendSources,
        sendFinish,
        sendStart,
        onError,
        redactToolErrors,
      }),
      ...init,
    });
  }

  toTextStreamResponse(init?: ResponseInit): Response {
    return createTextStreamResponse({
      stream: this.textStream,
      ...init,
    });
  }
}
