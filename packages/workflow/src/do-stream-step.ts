import type {
  LanguageModelV4Prompt,
  SharedV4ProviderMetadata,
} from '@ai-sdk/provider';
import {
  experimental_streamLanguageModelCall as streamModelCall,
  gateway,
  NoOutputGeneratedError,
  type LanguageModel,
  type ToolSet,
} from 'ai';
import { isOutputChunk, logWarnings, prepareRetries } from 'ai/internal';
import { createIdGenerator } from '@ai-sdk/provider-utils';
import { languageModelPromptToModelMessages } from './language-model-prompt-to-model-messages.js';
import {
  createModelCallTimeouts,
  readUntilAborted,
} from './model-call-timeouts.js';
import {
  resolveSerializableTools,
  type SerializableToolDef,
} from './serializable-schema.js';
import {
  runModelCallWithTelemetry,
  type LanguageModelCallTelemetry,
} from './model-call-telemetry.js';

import {
  asFatalModelStepError,
  MODEL_STEP_MAX_RETRIES,
} from './model-step-retries.js';
import type {
  ModelCallFinish as StreamFinish,
  ModelCallOptions as DoStreamStepOptions,
  ModelCallPerformance,
  ModelCallRawContentPart as DoStreamStepRawContentPart,
  ModelCallResult as DoStreamStepResult,
  ModelCallStreamPart,
  ParsedToolCall,
  ProviderExecutedToolResult,
  ToolInputLifecycleEvent,
} from './model-call.js';

// Preserve existing imports while the durable step keeps its name and payload.
export type {
  ModelCallFinish as StreamFinish,
  ModelCallOptions as DoStreamStepOptions,
  ModelCallRawContentPart as DoStreamStepRawContentPart,
  ModelCallRawResult as DoStreamStepRawResult,
  ModelCallResult as DoStreamStepResult,
  ModelCallStreamPart,
  ModelStopCondition,
  ParsedToolCall,
  ProviderExecutedToolResult,
  ToolInputLifecycleEvent,
} from './model-call.js';

export async function doStreamStep(
  conversationPrompt: LanguageModelV4Prompt,
  modelInit: LanguageModel,
  writable?: WritableStream<ModelCallStreamPart<ToolSet>>,
  serializedTools?: Record<string, SerializableToolDef>,
  options?: DoStreamStepOptions,
): Promise<DoStreamStepResult> {
  'use step';

  try {
    return await runModelCallWithTelemetry({
      telemetry: options?.telemetry,
      serializedTools,
      execute: languageModelCallTelemetry =>
        streamModelStep(
          conversationPrompt,
          modelInit,
          writable,
          serializedTools,
          options,
          languageModelCallTelemetry,
        ),
    });
  } catch (error) {
    // Model-call retries are handled below. A fatal failure keeps the
    // workflow runtime from adding another retry layer around the step.
    throw asFatalModelStepError(error);
  }
}

doStreamStep.maxRetries = MODEL_STEP_MAX_RETRIES;

// Short: the id is repeated on every part of a response, and it only has to
// tell apart the executions of one model call.
const generateAttemptId = createIdGenerator({ size: 8 });

/** Where one execution of a model step writes its stream parts. */
interface ModelStepOutput {
  writer: WritableStreamDefaultWriter<ModelCallStreamPart<ToolSet>>;
  /** Identifies this execution on every part it writes. */
  attemptId: string;
  /** Settles when the part that announces this execution was written. */
  announced: Promise<void>;
}

async function streamModelStep(
  conversationPrompt: LanguageModelV4Prompt,
  modelInit: LanguageModel,
  writable: WritableStream<ModelCallStreamPart<ToolSet>> | undefined,
  serializedTools: Record<string, SerializableToolDef> | undefined,
  options: DoStreamStepOptions | undefined,
  languageModelCallTelemetry: LanguageModelCallTelemetry | undefined,
): Promise<DoStreamStepResult> {
  if (writable == null) {
    return streamModelCallToOutput(
      conversationPrompt,
      modelInit,
      undefined,
      serializedTools,
      options,
      languageModelCallTelemetry,
    );
  }

  // A model step can run more than once: the workflow runtime runs it again
  // when an execution did not report its outcome, and an execution that the
  // runtime has given up on can still be writing. Every part carries the id of
  // the execution that wrote it, so a reader can keep one execution's parts.
  const attemptId = generateAttemptId();
  // Acquire the writer once to avoid per-chunk lock overhead.
  const writer = writable.getWriter();
  // Before the model is called, so that these writes overlap the provider
  // request: first the parts the workflow held back for this step, then the
  // part that announces this execution. It invalidates parts left by an
  // earlier execution. Later writes are queued behind these; they are awaited
  // before the first of them.
  const announced = Promise.all([
    ...(options?.streamPrelude ?? []).map(part => writer.write(part)),
    writer.write({ type: 'reset-step', attemptId }),
  ]).then(() => {});
  announced.catch(() => {});

  try {
    const result = await streamModelCallToOutput(
      conversationPrompt,
      modelInit,
      { writer, attemptId, announced },
      serializedTools,
      options,
      languageModelCallTelemetry,
    );
    // A call that ends before it streams anything still has to deliver the
    // parts that the workflow handed to it.
    await announced;
    return result;
  } finally {
    writer.releaseLock();
  }
}

async function streamModelCallToOutput(
  conversationPrompt: LanguageModelV4Prompt,
  modelInit: LanguageModel,
  output: ModelStepOutput | undefined,
  serializedTools: Record<string, SerializableToolDef> | undefined,
  options: DoStreamStepOptions | undefined,
  languageModelCallTelemetry: LanguageModelCallTelemetry | undefined,
): Promise<DoStreamStepResult> {
  const writer = output?.writer;
  const attemptId = output?.attemptId;
  const timeout =
    options?.timeoutAt == null ? undefined : options.timeoutAt - Date.now();

  // AbortSignal.timeout(0) does not abort synchronously. Check the deadline
  // explicitly so an expired call never reaches the model, including when a
  // durable step is retried after the original timeout has elapsed.
  if (options?.abortSignal?.aborted || (timeout != null && timeout <= 0)) {
    return { aborted: true };
  }

  const callAbortSignal =
    timeout == null
      ? options?.abortSignal
      : options?.abortSignal == null
        ? AbortSignal.timeout(timeout)
        : AbortSignal.any([options.abortSignal, AbortSignal.timeout(timeout)]);

  // The step, first-chunk, and chunk timeouts apply to this model call only.
  const timeouts = createModelCallTimeouts({
    abortSignal: callAbortSignal,
    stepTimeoutMs: options?.stepTimeoutMs,
    firstChunkTimeoutMs: options?.firstChunkTimeoutMs,
    chunkTimeoutMs: options?.chunkTimeoutMs,
  });
  const abortSignal = timeouts.abortSignal;

  // Resolve model inside step (must happen here for serialization boundary)
  const model =
    typeof modelInit === 'string'
      ? gateway.languageModel(modelInit)
      : modelInit;

  // Reconstruct tools from serializable definitions with Ajv validation.
  // Tools are serialized before crossing the step boundary because zod schemas
  // contain functions that can't be serialized by the workflow runtime.
  const toolInputLifecycleEvents: ToolInputLifecycleEvent[] = [];
  const repairedToolCallIds = new Set<string>();
  const repairToolCall = options?.repairToolCall;
  const trackedRepairToolCall = repairToolCall
    ? async (repairOptions: Parameters<typeof repairToolCall>[0]) => {
        const repaired = await repairToolCall(repairOptions);
        if (repaired != null) {
          repairedToolCallIds.add(repairOptions.toolCall.toolCallId);
        }
        return repaired;
      }
    : undefined;
  const tools = serializedTools
    ? resolveSerializableTools(serializedTools)
    : undefined;
  // streamModelCall derives the model responseFormat from its output spec.
  // WorkflowAgent parses output outside the model-call helper, so this minimal
  // output spec only carries the responseFormat across the step boundary.
  const outputSpec =
    options?.responseFormat == null
      ? undefined
      : {
          name: 'workflow',
          responseFormat: Promise.resolve(options.responseFormat),
          async parseCompleteOutput() {
            throw new Error(
              'WorkflowAgent does not use streamModelCall output parsing.',
            );
          },
          // Explicit `undefined` keeps the inferred return types compatible
          // with the Output interface (an empty body would infer `void`).
          async parsePartialOutput() {
            // oxlint-disable-next-line unicorn/no-useless-undefined
            return undefined;
          },
          createElementStreamTransform() {
            // oxlint-disable-next-line unicorn/no-useless-undefined
            return undefined;
          },
        };

  // streamModelCall handles prompt standardization, tool preparation,
  // model.doStream(), and stream part transformation. Retries are applied
  // around the model dispatch because streamModelCall itself does not retry.
  const { retry } = prepareRetries({
    maxRetries: options?.maxRetries,
    abortSignal,
  });
  // The step timeout covers dispatch, SDK retries, and stream consumption.
  timeouts.startStepTimeout();
  const modelStream = await (async () => {
    try {
      const { stream } = await retry(() =>
        streamModelCall({
          model,
          // streamModelCall expects Prompt (ModelMessage[]) but we pass the
          // pre-converted LanguageModelV4Prompt. standardizePrompt inside
          // streamModelCall handles both formats.
          messages: languageModelPromptToModelMessages(conversationPrompt),
          allowSystemInMessages: true,
          tools,
          toolChoice: options?.toolChoice,
          toolOrder: options?.toolOrder,
          includeRawChunks: options?.includeRawChunks,
          providerOptions: options?.providerOptions,
          abortSignal,
          headers: options?.headers,
          reasoning: options?.reasoning,
          output: outputSpec,
          maxOutputTokens: options?.maxOutputTokens,
          temperature: options?.temperature,
          topP: options?.topP,
          topK: options?.topK,
          presencePenalty: options?.presencePenalty,
          frequencyPenalty: options?.frequencyPenalty,
          stopSequences: options?.stopSequences,
          seed: options?.seed,
          repairToolCall: trackedRepairToolCall,
          download: options?.download,
          ...languageModelCallTelemetry,
        }),
      );

      return stream;
    } catch (error) {
      timeouts.clear();

      // An abort reason is an ordinary error, so the aborted signal decides
      // whether the failure is an abort.
      if (abortSignal?.aborted) {
        return;
      }

      throw error;
    }
  })();

  if (modelStream == null) {
    return { aborted: true };
  }

  // Consume the stream: capture data and write to writable in real-time
  const toolCalls: ParsedToolCall[] = [];
  const providerExecutedToolResults = new Map<
    string,
    ProviderExecutedToolResult
  >();
  let finish: StreamFinish | undefined;

  // Minimal aggregation — only what buildStepResult needs outside the step.
  const content: DoStreamStepRawContentPart[] = [];
  const textPartIndexes = new Map<string, number>();
  const reasoningParts: Array<{
    text: string;
    providerMetadata?: SharedV4ProviderMetadata;
  }> = [];
  const reasoningPartIndexes = new Map<string, number>();
  let responseMetadata:
    | { id?: string; timestamp?: Date; modelId?: string }
    | undefined;
  let warnings: unknown[] | undefined;
  let performance: ModelCallPerformance | undefined;
  let terminalError: unknown;
  let hasTerminalError = false;
  let hasReceivedOutputChunk = false;
  const ongoingToolCallToolNames = new Map<string, string>();

  // The provider response stream has started. Like in streamText, the wait
  // for its first output chunk starts here.
  timeouts.startFirstChunkTimeout();

  try {
    await output?.announced;

    for await (const part of readUntilAborted(modelStream, abortSignal)) {
      // Only model output counts for the first-chunk and chunk timeouts.
      // Metadata, start and end markers, and empty deltas do not.
      if (isOutputChunk(part)) {
        hasReceivedOutputChunk = true;
        timeouts.onOutputChunk();
      }

      switch (part.type) {
        case 'tool-input-start':
          ongoingToolCallToolNames.set(part.id, part.toolName);
          if (
            serializedTools?.[part.toolName]?.hasOnInputStart ||
            serializedTools?.[part.toolName]?.hasOnInputDelta ||
            serializedTools?.[part.toolName]?.hasOnInputAvailable
          ) {
            toolInputLifecycleEvents.push(['start', part.id, part.toolName]);
          }
          break;
        case 'tool-input-delta': {
          const toolName = ongoingToolCallToolNames.get(part.id);
          if (
            toolName != null &&
            serializedTools?.[toolName]?.hasOnInputDelta
          ) {
            toolInputLifecycleEvents.push(['delta', part.id, part.delta]);
          }
          break;
        }
        case 'text-start':
          upsertTextContentPart({
            content,
            textPartIndexes,
            id: part.id,
            providerMetadata: part.providerMetadata,
          });
          break;
        case 'text-delta':
          upsertTextContentPart({
            content,
            textPartIndexes,
            id: part.id,
            textDelta: part.text,
            providerMetadata: part.providerMetadata,
          });
          break;
        case 'text-end':
          upsertTextContentPart({
            content,
            textPartIndexes,
            id: part.id,
            providerMetadata: part.providerMetadata,
          });
          textPartIndexes.delete(part.id);
          break;
        case 'reasoning-start':
          upsertReasoningContentPart({
            content,
            reasoningParts,
            reasoningPartIndexes,
            id: part.id,
            providerMetadata: part.providerMetadata,
          });
          break;
        case 'reasoning-delta':
          upsertReasoningContentPart({
            content,
            reasoningParts,
            reasoningPartIndexes,
            id: part.id,
            textDelta: part.text,
            providerMetadata: part.providerMetadata,
          });
          break;
        case 'reasoning-end':
          upsertReasoningContentPart({
            content,
            reasoningParts,
            reasoningPartIndexes,
            id: part.id,
            providerMetadata: part.providerMetadata,
          });
          reasoningPartIndexes.delete(part.id);
          break;
        case 'file':
          content.push({
            type: 'file',
            data: part.file.base64,
            mediaType: part.file.mediaType,
            ...(part.providerMetadata != null
              ? { providerMetadata: part.providerMetadata }
              : {}),
          });
          break;
        case 'source':
        case 'custom':
          content.push(part);
          break;
        case 'tool-approval-request':
          content.push({
            type: 'tool-approval-request',
            approvalId: part.approvalId,
            toolCallId: part.toolCall.toolCallId,
          });
          break;
        case 'tool-call': {
          // parseToolCall adds dynamic/invalid/error at runtime
          const toolCallPart = part as typeof part & Partial<ParsedToolCall>;
          const toolCallIndex = toolCalls.length;
          const lifecycleToolName = ongoingToolCallToolNames.get(
            toolCallPart.toolCallId,
          );
          ongoingToolCallToolNames.delete(toolCallPart.toolCallId);
          // A provider can send the tool call without streaming the input
          // first, so the tool name does not always come from a start event.
          const availableToolName = lifecycleToolName ?? toolCallPart.toolName;
          if (serializedTools?.[availableToolName]?.hasOnInputAvailable) {
            toolInputLifecycleEvents.push([
              'available',
              toolCallPart.toolCallId,
            ]);
          }
          toolCalls.push({
            type: 'tool-call',
            toolCallId: toolCallPart.toolCallId,
            toolName: toolCallPart.toolName,
            input: toolCallPart.input,
            providerExecuted: toolCallPart.providerExecuted,
            providerMetadata: toolCallPart.providerMetadata,
            title: toolCallPart.title,
            toolMetadata: toolCallPart.toolMetadata,
            dynamic: toolCallPart.dynamic,
            invalid: toolCallPart.invalid,
            error: toolCallPart.error,
          });
          content.push({ type: 'tool-call', toolCallIndex });
          break;
        }
        case 'tool-result':
          if (part.providerExecuted) {
            providerExecutedToolResults.set(part.toolCallId, {
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              result: part.output,
              isError: false,
              dynamic: part.dynamic,
              providerMetadata: part.providerMetadata,
            });
            content.push({
              type: 'provider-tool-result',
              toolCallId: part.toolCallId,
            });
          }
          break;
        case 'tool-error': {
          const errorPart = part as typeof part & {
            providerExecuted?: boolean;
          };
          if (errorPart.providerExecuted) {
            providerExecutedToolResults.set(errorPart.toolCallId, {
              toolCallId: errorPart.toolCallId,
              toolName: errorPart.toolName,
              result: errorPart.error,
              isError: true,
              dynamic: errorPart.dynamic,
              providerMetadata: errorPart.providerMetadata,
            });
            content.push({
              type: 'provider-tool-result',
              toolCallId: errorPart.toolCallId,
            });
          }
          break;
        }
        case 'model-call-end':
          timeouts.clearOutputTimeouts();
          finish = {
            finishReason: part.finishReason,
            rawFinishReason: part.rawFinishReason,
            usage: part.usage,
            providerMetadata: part.providerMetadata as
              | Record<string, unknown>
              | undefined,
          };
          performance = part.performance;
          break;
        case 'model-call-start':
          warnings = part.warnings;
          break;
        case 'model-call-response-metadata':
          responseMetadata = part;
          break;
      }

      // Write to writable in real-time
      if (writer) {
        if (part.type === 'tool-approval-request') {
          await writer.write({
            type: 'tool-approval-request',
            approvalId: part.approvalId,
            toolCallId: part.toolCall.toolCallId,
            ...(part.signature != null ? { signature: part.signature } : {}),
            attemptId,
          });
        } else if (
          // The original schema must validate and normalize these calls outside
          // the step before they become available to UI stream consumers. The
          // matching `tool-error` for an invalid call (emitted by
          // streamModelCall immediately after the `tool-call`) is deferred as
          // well, so `writeDeferredToolCalls` stays the sole emitter.
          // Otherwise the UI stream would receive a duplicate `tool-error`
          // chunk, and the one written here would arrive before its deferred
          // `tool-call`.
          !(
            (part.type === 'tool-call' ||
              (part.type === 'tool-error' && !part.providerExecuted)) &&
            serializedTools?.[part.toolName]?.hasOwnValidator
          )
        ) {
          await writer.write({ ...part, attemptId });
        }
      }

      if (part.type === 'error' && !hasTerminalError) {
        // Retain the first model error as step data. Throwing here would make
        // the durable workflow runtime retry the model step and normalize the
        // original value before WorkflowAgent can surface it. Continue
        // consuming so the existing finish reason and usage are preserved.
        terminalError = part.error;
        hasTerminalError = true;
      }
    }
  } catch (error) {
    if (abortSignal?.aborted) {
      return { aborted: true };
    }

    throw error;
  } finally {
    timeouts.clear();
  }

  if (
    abortSignal?.aborted ||
    (options?.timeoutAt != null && options.timeoutAt <= Date.now())
  ) {
    return { aborted: true };
  }

  if (finish == null && !hasReceivedOutputChunk && !hasTerminalError) {
    terminalError = new NoOutputGeneratedError({
      message:
        'No output generated. The model stream ended without a finish chunk.',
    });
    hasTerminalError = true;
  }

  logWarnings({
    warnings: (warnings ?? []) as Parameters<typeof logWarnings>[0]['warnings'],
    provider: model.provider,
    model: model.modelId,
  });

  return {
    ...(attemptId != null ? { attemptId } : {}),
    toolCalls,
    finish,
    raw: {
      content,
      reasoning: reasoningParts,
      responseMetadata,
      performance,
      warnings,
    },
    model: { provider: model.provider, modelId: model.modelId },
    providerExecutedToolResults,
    toolInputLifecycleEvents,
    repairedToolCallIds: [...repairedToolCallIds],
    ...(hasTerminalError ? { terminalError } : {}),
  };
}

function upsertTextContentPart({
  content,
  textPartIndexes,
  id,
  textDelta,
  providerMetadata,
}: {
  content: DoStreamStepRawContentPart[];
  textPartIndexes: Map<string, number>;
  id: string;
  textDelta?: string;
  providerMetadata?: SharedV4ProviderMetadata;
}) {
  let partIndex = textPartIndexes.get(id);

  if (partIndex == null) {
    partIndex =
      content.push({
        type: 'text',
        text: '',
        ...(providerMetadata != null ? { providerMetadata } : {}),
      }) - 1;
    textPartIndexes.set(id, partIndex);
  }

  const part = content[partIndex];

  if (part.type !== 'text') {
    throw new Error(`Expected text content at index ${partIndex}.`);
  }

  if (textDelta != null) {
    part.text += textDelta;
  }

  if (providerMetadata != null) {
    part.providerMetadata = providerMetadata;
  }
}

function upsertReasoningContentPart({
  content,
  reasoningParts,
  reasoningPartIndexes,
  id,
  textDelta,
  providerMetadata,
}: {
  content: DoStreamStepRawContentPart[];
  reasoningParts: Array<{
    text: string;
    providerMetadata?: SharedV4ProviderMetadata;
  }>;
  reasoningPartIndexes: Map<string, number>;
  id: string;
  textDelta?: string;
  providerMetadata?: SharedV4ProviderMetadata;
}) {
  let partIndex = reasoningPartIndexes.get(id);
  if (partIndex == null) {
    partIndex =
      reasoningParts.push({
        text: '',
        ...(providerMetadata != null ? { providerMetadata } : {}),
      }) - 1;
    reasoningPartIndexes.set(id, partIndex);
    content.push({ type: 'reasoning', reasoningIndex: partIndex });
  }
  const part = reasoningParts[partIndex];
  if (textDelta != null) part.text += textDelta;
  if (providerMetadata != null) part.providerMetadata = providerMetadata;
}
