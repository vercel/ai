import {
  generateId,
  type Context,
  type InferToolSetContext,
  type ModelMessage,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import { fromHarnessV2UserMessage } from './user-message';
import type {
  CallWarning,
  ContentPart,
  GenerateTextOnEndCallback,
  GenerateTextOnStartCallback,
  GenerateTextOnStepEndCallback,
  GenerateTextOnStepStartCallback,
  OnLanguageModelCallEndCallback,
  OnLanguageModelCallStartCallback,
  OnToolExecutionEndCallback,
  OnToolExecutionStartCallback,
  OutputInterface as Output,
  ProviderMetadata,
  StepResult,
  TextStreamPart,
  ToolExecutionEndEvent,
  ToolExecutionStartEvent,
  TypedToolCall,
  TypedToolError,
  TypedToolResult,
} from 'ai';
import {
  addLanguageModelUsage,
  asLanguageModelUsage,
  createNullLanguageModelUsage,
  DefaultStepResult,
} from 'ai/internal';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type { HarnessV2TurnSettings } from '../../../v2/harness-v2-turn-settings';
import type { HarnessAgentLog } from './create-log';
import type { HarnessAgentStreamPart } from './create-stream-writer';
import {
  translateCallWarning,
  translateFinishReason,
  translateStreamPart,
} from './translate-stream-part';
import { nowTimestamp, PROCESS_ID } from './process-clock';
import {
  computeStepPerformance,
  extractToolExecutionMs,
  type TimestampedAnchor,
} from './step-performance';

/**
 * Construction-time lifecycle callbacks supported by `HarnessAgent` v2.
 */
export type HarnessV2LifecycleCallbacks<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
> = {
  /**
   * Called when a turn begins, before any model steps.
   */
  readonly onStart?: GenerateTextOnStartCallback<
    TOOLS,
    RUNTIME_CONTEXT,
    OUTPUT
  >;

  /**
   * Called when a model step begins.
   */
  readonly onStepStart?: GenerateTextOnStepStartCallback<
    TOOLS,
    RUNTIME_CONTEXT,
    OUTPUT
  >;

  /**
   * Called immediately before the harness begins emitting a model response.
   */
  readonly onLanguageModelCallStart?: OnLanguageModelCallStartCallback;

  /**
   * Called after a model response is complete and before its tool execution
   * lifecycle callbacks are delivered.
   */
  readonly onLanguageModelCallEnd?: OnLanguageModelCallEndCallback<TOOLS>;

  /**
   * Called before each harness or host tool execution is reported.
   */
  readonly onToolExecutionStart?: OnToolExecutionStartCallback<TOOLS>;

  /**
   * Called after each harness or host tool execution is reported.
   */
  readonly onToolExecutionEnd?: OnToolExecutionEndCallback<TOOLS>;

  /**
   * Called after each completed model step.
   */
  readonly onStepEnd?: GenerateTextOnStepEndCallback<TOOLS, RUNTIME_CONTEXT>;

  /**
   * Called when a turn completes.
   */
  readonly onEnd?: GenerateTextOnEndCallback<TOOLS, RUNTIME_CONTEXT>;
};

/**
 * Drive-side observer that fires `HarnessV2LifecycleCallbacks` in causal order
 * as stream parts are emitted by a drive.
 */
export type HarnessV2DriveLifecycleObserver = {
  /**
   * Observes a stream part emitted by the drive.
   */
  observe(options: {
    /**
     * Stream part emitted by the drive.
     */
    part: HarnessAgentStreamPart;

    /**
     * Effect attempt ID that produced the part, if any.
     */
    startId?: string;

    /**
     * Log key of the record, if any.
     */
    key?: string;

    /**
     * Epoch timestamp in milliseconds when the part was emitted, if recorded.
     */
    timestamp?: number;

    /**
     * Process ID of the realm that recorded `timestamp`, if recorded.
     */
    pid?: string;
  }): void;

  /**
   * Observes retraction of interrupted effect attempts.
   */
  retract(options: {
    /**
     * Start IDs of retracted effect attempts.
     */
    startIds: readonly string[];
  }): void;

  /**
   * Resolves once all queued async lifecycle callbacks have settled.
   */
  flush(): Promise<void>;
};

/**
 * Returns whether at least one lifecycle callback is configured.
 */
export function hasLifecycleCallbacks<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>(options: {
  callbacks?: HarnessV2LifecycleCallbacks<TOOLS, RUNTIME_CONTEXT, OUTPUT>;
}): boolean {
  const { callbacks } = options;
  if (callbacks == null) return false;
  return (
    callbacks.onStart != null ||
    callbacks.onStepStart != null ||
    callbacks.onLanguageModelCallStart != null ||
    callbacks.onLanguageModelCallEnd != null ||
    callbacks.onToolExecutionStart != null ||
    callbacks.onToolExecutionEnd != null ||
    callbacks.onStepEnd != null ||
    callbacks.onEnd != null
  );
}

/**
 * Collected text content for the current step.
 */
type CollectedTextContent = {
  /**
   * Content type.
   */
  type: 'text';

  /**
   * Accumulated text.
   */
  text: string;

  /**
   * Latest provider metadata, if any.
   */
  providerMetadata?: ProviderMetadata;
};

/**
 * Collected reasoning content for the current step.
 */
type CollectedReasoningContent = {
  /**
   * Content type.
   */
  type: 'reasoning';

  /**
   * Accumulated reasoning text.
   */
  text: string;

  /**
   * Latest provider metadata, if any.
   */
  providerMetadata?: ProviderMetadata;
};

/**
 * Translated stream part belonging to the current step, tagged with its effect
 * attempt ID so retractions can discard it cleanly.
 */
type RecordedStepPart<TOOLS extends ToolSet> = {
  /**
   * Translated AI SDK stream part.
   */
  part: TextStreamPart<TOOLS>;

  /**
   * Effect attempt ID, if any.
   */
  startId?: string;

  /**
   * Log key of the record, if any.
   */
  key?: string;

  /**
   * Timestamp when the part was observed.
   */
  timestamp: number;

  /**
   * Process ID of the realm that recorded `timestamp`, if recorded.
   */
  pid?: string;

  /**
   * Engine-measured tool execution duration in milliseconds, if recorded.
   */
  toolExecutionMs?: number;
};

/**
 * Invokes a callback inside `Promise.allSettled` so callback errors never break
 * the turn.
 */
async function invokeCallback<EVENT>(options: {
  callback?: (event: EVENT) => unknown;
  event: EVENT;
}): Promise<void> {
  if (options.callback == null) return;
  await Promise.allSettled([
    Promise.resolve().then(() => options.callback!(options.event)),
  ]);
}

/**
 * Finds the latest `prompt` submission matching `submissionIds` (or in the
 * current turn when `submissionIds` is omitted).
 */
function findPromptSubmission(options: {
  log: HarnessAgentLog;
  submissionIds?: readonly string[];
}) {
  const { log, submissionIds } = options;
  if (submissionIds != null && submissionIds.length > 0) {
    const byId = new Map(
      log.getSubmissions().map(submission => [submission.id, submission]),
    );
    for (let index = submissionIds.length - 1; index >= 0; index--) {
      const candidate = byId.get(submissionIds[index]);
      if (candidate?.data.type === 'prompt') {
        return candidate;
      }
    }
  }
  const latestTurn = log.getLatestTurn();
  if (latestTurn == null) return;
  for (let index = latestTurn.submissions.length - 1; index >= 0; index--) {
    const candidate = latestTurn.submissions[index];
    if (candidate?.data.type === 'prompt') {
      return candidate;
    }
  }
}

/**
 * Builds the `onLanguageModelCallStart` tool definitions from turn settings.
 */
function toLanguageModelTools(options: { settings?: HarnessV2TurnSettings }) {
  const specs = options.settings?.activeTools ?? [];
  if (specs.length === 0) return;
  return specs.map(spec => {
    const tool: {
      type: 'function';
      name: string;
      description?: string;
      inputSchema?: typeof spec.inputSchema;
    } = {
      type: 'function',
      name: spec.name,
    };
    if (spec.description != null) {
      tool.description = spec.description;
    }
    if (spec.inputSchema != null) {
      tool.inputSchema = spec.inputSchema;
    }
    return tool;
  });
}

/**
 * Creates a drive-side lifecycle observer that tracks turn, step, model-call,
 * and tool-execution boundaries from the stream parts emitted by a drive and
 * invokes configured `HarnessV2LifecycleCallbacks` in strict order.
 */
export function createDriveLifecycleObserver<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>(options: {
  /**
   * Authoritative engine log for the session.
   */
  log: HarnessAgentLog;

  /**
   * Identifier of the harness adapter.
   */
  harnessId: string;

  /**
   * Combined built-in and host tools of the agent.
   */
  tools: TOOLS;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Optional structured output specification.
   */
  output?: OUTPUT;

  /**
   * Normalized additional HTTP headers, if configured.
   */
  headers?: Readonly<Record<string, string>>;

  /**
   * Construction-time lifecycle callbacks.
   */
  callbacks: HarnessV2LifecycleCallbacks<TOOLS, RUNTIME_CONTEXT, OUTPUT>;

  /**
   * Resolves the active turn's host-only `runtimeContext` and `toolsContext`.
   */
  resolveTurnContext: (options: {
    submissionIds?: readonly string[];
  }) => Promise<{
    runtimeContext: RUNTIME_CONTEXT;
    toolsContext: InferToolSetContext<TOOLS>;
  }>;
}): HarnessV2DriveLifecycleObserver {
  const {
    log,
    harnessId,
    tools,
    builtinTools,
    output,
    headers,
    callbacks,
    resolveTurnContext,
  } = options;
  const provider = `harness:${harnessId}`;

  let pending: Promise<void> = Promise.resolve();
  let callId = generateId();
  let modelId = '';
  let turnSettings: HarnessV2TurnSettings | undefined;
  let turnMessages: ModelMessage[] = [];
  let turnRuntimeContext = {} as RUNTIME_CONTEXT;
  let turnToolsContext = {} as InferToolSetContext<TOOLS>;
  let activeToolNames: string[] = Object.keys(tools);
  let started = false;
  let stepOpen = false;
  let ended = false;
  let stepNumber = 0;
  let stepStart: TimestampedAnchor | undefined;
  let completedSteps: Array<StepResult<TOOLS, RUNTIME_CONTEXT>> = [];
  let stepParts: Array<RecordedStepPart<TOOLS>> = [];
  let stepWarnings: CallWarning[] = [];
  const retractedStartIds = new Set<string>();

  /**
   * Loads prompt metadata and host-only context for the current turn.
   */
  async function loadTurnMetadata(loadOptions: {
    submissionIds?: readonly string[];
  }): Promise<void> {
    const promptSubmission = findPromptSubmission({
      log,
      submissionIds: loadOptions.submissionIds,
    });
    if (promptSubmission != null && promptSubmission.data.type === 'prompt') {
      turnSettings = promptSubmission.data.settings;
      turnMessages = [
        fromHarnessV2UserMessage({ message: promptSubmission.data.message }),
      ];
      if (turnSettings.model != null) {
        modelId = turnSettings.model;
      }
      const activeBuiltinNames =
        turnSettings.activeBuiltinToolNames ?? Object.keys(builtinTools);
      activeToolNames = [
        ...activeBuiltinNames,
        ...turnSettings.activeTools.map(spec => spec.name),
      ];
    } else {
      turnSettings = undefined;
      turnMessages = [];
      activeToolNames = Object.keys(tools);
    }
    const resolved = await resolveTurnContext({
      submissionIds: loadOptions.submissionIds,
    });
    turnRuntimeContext = resolved.runtimeContext;
    turnToolsContext = resolved.toolsContext;
  }

  /**
   * Fires `onStart` once per turn.
   */
  async function ensureTurnStarted(startOptions?: {
    submissionIds?: readonly string[];
  }): Promise<void> {
    if (started) return;
    started = true;
    await loadTurnMetadata({ submissionIds: startOptions?.submissionIds });
    await invokeCallback({
      callback: callbacks.onStart,
      event: {
        callId,
        operationId: 'ai.harness',
        provider,
        modelId,
        tools,
        toolChoice: undefined,
        activeTools: activeToolNames,
        toolOrder: [],
        maxRetries: 0,
        timeout: undefined,
        headers,
        providerOptions: undefined,
        output,
        toolsContext: turnToolsContext,
        runtimeContext: turnRuntimeContext,
        instructions: turnSettings?.instructions,
        messages: turnMessages,
      },
    });
  }

  /**
   * Fires `onStepStart` and `onLanguageModelCallStart` once per step.
   */
  async function ensureStepOpen(): Promise<void> {
    if (!started) {
      await ensureTurnStarted();
    }
    if (stepOpen || ended) return;
    stepOpen = true;
    await invokeCallback({
      callback: callbacks.onStepStart,
      event: {
        callId,
        provider,
        modelId,
        stepNumber,
        tools,
        toolChoice: undefined,
        activeTools: activeToolNames,
        toolOrder: [],
        steps: [...completedSteps],
        providerOptions: undefined,
        output,
        runtimeContext: turnRuntimeContext,
        toolsContext: turnToolsContext,
        instructions: turnSettings?.instructions,
        messages: turnMessages,
      },
    });

    await invokeCallback({
      callback: callbacks.onLanguageModelCallStart,
      event: {
        callId,
        provider,
        modelId,
        instructions: turnSettings?.instructions,
        messages: turnMessages,
        tools: toLanguageModelTools({ settings: turnSettings }),
      },
    });
  }

  /**
   * Materializes collected `ContentPart`s and tool execution records from the
   * current step's surviving parts.
   */
  function buildStepData(): {
    content: Array<ContentPart<TOOLS>>;
    modelCallContent: Array<ContentPart<TOOLS>>;
    toolExecutions: Array<{
      toolCall: TypedToolCall<TOOLS>;
      toolOutput: TypedToolResult<TOOLS> | TypedToolError<TOOLS>;
      toolExecutionMs: number;
    }>;
  } {
    const content: Array<ContentPart<TOOLS>> = [];
    const textById = new Map<string, CollectedTextContent>();
    const reasoningById = new Map<string, CollectedReasoningContent>();
    const toolCallsById = new Map<
      string,
      { toolCall: TypedToolCall<TOOLS>; startedAt: number }
    >();
    const toolExecutions: Array<{
      toolCall: TypedToolCall<TOOLS>;
      toolOutput: TypedToolResult<TOOLS> | TypedToolError<TOOLS>;
      toolExecutionMs: number;
    }> = [];

    for (const { part, timestamp } of stepParts) {
      switch (part.type) {
        case 'text-start':
        case 'text-delta': {
          let entry = textById.get(part.id);
          if (entry == null) {
            entry = { type: 'text', text: '' };
            textById.set(part.id, entry);
            content.push(entry);
          }
          if (part.type === 'text-delta') entry.text += part.text;
          if (part.providerMetadata != null) {
            entry.providerMetadata = part.providerMetadata;
          }
          break;
        }
        case 'reasoning-start':
        case 'reasoning-delta': {
          let entry = reasoningById.get(part.id);
          if (entry == null) {
            entry = { type: 'reasoning', text: '' };
            reasoningById.set(part.id, entry);
            content.push(entry);
          }
          if (part.type === 'reasoning-delta') entry.text += part.text;
          if (part.providerMetadata != null) {
            entry.providerMetadata = part.providerMetadata;
          }
          break;
        }
        case 'file':
        case 'source':
        case 'tool-approval-request':
        case 'tool-approval-response':
          content.push(part);
          break;
        case 'tool-call':
          content.push(part);
          toolCallsById.set(part.toolCallId, {
            toolCall: part,
            startedAt: timestamp,
          });
          break;
        case 'tool-result':
          if (!part.preliminary) {
            content.push(part);
            const tracked = toolCallsById.get(part.toolCallId);
            if (tracked != null) {
              toolExecutions.push({
                toolCall: tracked.toolCall,
                toolOutput: part,
                toolExecutionMs: Math.max(0, timestamp - tracked.startedAt),
              });
            }
          }
          break;
        case 'tool-error': {
          content.push(part);
          const tracked = toolCallsById.get(part.toolCallId);
          if (tracked != null) {
            toolExecutions.push({
              toolCall: tracked.toolCall,
              toolOutput: part,
              toolExecutionMs: Math.max(0, timestamp - tracked.startedAt),
            });
          }
          break;
        }
      }
    }

    const modelCallContent = content.filter(
      part =>
        part.type !== 'tool-result' &&
        part.type !== 'tool-error' &&
        part.type !== 'tool-approval-request' &&
        part.type !== 'tool-approval-response',
    );

    return { content, modelCallContent, toolExecutions };
  }

  /**
   * Processes one observed stream part on the sequential callback queue.
   */
  async function handlePart(handleOptions: {
    part: HarnessAgentStreamPart;
    startId?: string;
    key?: string;
    timestamp: number;
    pid?: string;
  }): Promise<void> {
    const { part, startId, key, timestamp, pid } = handleOptions;
    if (startId != null && retractedStartIds.has(startId)) return;

    switch (part.type) {
      case 'start-turn':
        callId = generateId();
        modelId = '';
        started = false;
        stepOpen = false;
        ended = false;
        stepNumber = 0;
        stepStart = { timestamp, pid };
        completedSteps = [];
        stepParts = [];
        stepWarnings = [];
        await ensureTurnStarted({ submissionIds: part.submissionIds });
        return;

      case 'stream-start':
        if (part.modelId != null) {
          modelId = part.modelId;
        }
        if (part.warnings != null && part.warnings.length > 0) {
          stepWarnings.push(
            ...part.warnings.map(warning => translateCallWarning({ warning })),
          );
        }
        return;

      case 'reset-step':
        stepParts = [];
        stepWarnings = [];
        stepStart = { timestamp, pid };
        return;

      case 'retract':
        for (const id of part.startIds) {
          retractedStartIds.add(id);
        }
        stepParts = stepParts.filter(
          entry =>
            entry.startId == null || !retractedStartIds.has(entry.startId),
        );
        return;

      case 'yield':
      case 'prompt-message':
      case 'steering-message':
        return;

      case 'finish-step': {
        await ensureStepOpen();
        const usage = asLanguageModelUsage(part.usage);
        const { finishReason, rawFinishReason } = translateFinishReason({
          finishReason: part.finishReason,
        });
        const providerMetadata = part.harnessMetadata;
        const { content, modelCallContent, toolExecutions } = buildStepData();
        const stepEnd: TimestampedAnchor = { timestamp, pid };
        const computed = computeStepPerformance({
          stepStart,
          stepEnd,
          records: stepParts,
          usage,
        });
        const performance = part.performance ?? computed.performance;

        await invokeCallback({
          callback: callbacks.onLanguageModelCallEnd,
          event: {
            callId,
            provider,
            modelId,
            finishReason,
            usage,
            content: modelCallContent,
            responseId: `${callId}-${stepNumber}`,
            providerMetadata,
            performance: {
              responseTimeMs: performance.responseTimeMs,
              effectiveOutputTokensPerSecond:
                performance.effectiveOutputTokensPerSecond,
              outputTokensPerSecond: performance.outputTokensPerSecond,
              inputTokensPerSecond: performance.inputTokensPerSecond,
              effectiveTotalTokensPerSecond:
                performance.effectiveTotalTokensPerSecond,
              timeToFirstOutputMs: performance.timeToFirstOutputMs,
              timeBetweenOutputChunksMs: performance.timeBetweenOutputChunksMs,
            },
          },
        });

        for (const execution of toolExecutions) {
          const toolExecutionMs =
            performance.toolExecutionMs[execution.toolCall.toolCallId] ??
            execution.toolExecutionMs;
          await invokeCallback({
            callback: callbacks.onToolExecutionStart,
            event: {
              callId,
              messages: turnMessages,
              toolCall: execution.toolCall,
              toolContext: undefined,
            } as ToolExecutionStartEvent<TOOLS>,
          });
          await invokeCallback({
            callback: callbacks.onToolExecutionEnd,
            event: {
              callId,
              messages: turnMessages,
              toolCall: execution.toolCall,
              toolContext: undefined,
              toolOutput: execution.toolOutput,
              toolExecutionMs,
            } as ToolExecutionEndEvent<TOOLS>,
          });
        }

        const step = new DefaultStepResult<TOOLS, RUNTIME_CONTEXT>({
          callId,
          stepNumber,
          provider,
          modelId,
          runtimeContext: turnRuntimeContext,
          toolsContext: turnToolsContext,
          content,
          finishReason,
          rawFinishReason,
          usage,
          performance,
          warnings: stepWarnings.length > 0 ? [...stepWarnings] : undefined,
          request: {},
          response: {
            id: `${callId}-${stepNumber}`,
            timestamp: new Date(timestamp),
            modelId,
            messages: [],
          },
          providerMetadata,
        });
        completedSteps.push(step);
        stepStart = stepEnd;
        await invokeCallback({
          callback: callbacks.onStepEnd,
          event: step,
        });
        stepOpen = false;
        stepNumber += 1;
        stepParts = [];
        stepWarnings = [];
        return;
      }

      case 'finish-turn': {
        if (!started) {
          await ensureTurnStarted();
        }
        if (ended || completedSteps.length === 0) return;
        ended = true;
        const usage = asLanguageModelUsage(part.totalUsage);
        const finalStep = completedSteps[completedSteps.length - 1];
        await invokeCallback({
          callback: callbacks.onEnd,
          event: {
            callId,
            stepNumber: finalStep.stepNumber,
            model: finalStep.model,
            toolsContext: finalStep.toolsContext,
            runtimeContext: finalStep.runtimeContext,
            content: completedSteps.flatMap(step => step.content),
            text: finalStep.text,
            reasoning: finalStep.reasoning,
            reasoningText: finalStep.reasoningText,
            files: completedSteps.flatMap(step => step.files),
            sources: completedSteps.flatMap(step => step.sources),
            toolCalls: completedSteps.flatMap(step => step.toolCalls),
            staticToolCalls: completedSteps.flatMap(
              step => step.staticToolCalls,
            ),
            dynamicToolCalls: completedSteps.flatMap(
              step => step.dynamicToolCalls,
            ),
            toolResults: completedSteps.flatMap(step => step.toolResults),
            staticToolResults: completedSteps.flatMap(
              step => step.staticToolResults,
            ),
            dynamicToolResults: completedSteps.flatMap(
              step => step.dynamicToolResults,
            ),
            finishReason: finalStep.finishReason,
            rawFinishReason: finalStep.rawFinishReason,
            stoppedBy: 'model',
            usage,
            totalUsage: usage,
            warnings: completedSteps.flatMap(step => step.warnings ?? []),
            request: finalStep.request,
            response: finalStep.response,
            providerMetadata: finalStep.providerMetadata,
            responseMessages: completedSteps.flatMap(
              step => step.response.messages,
            ),
            steps: [...completedSteps],
            finalStep,
          },
        });
        return;
      }

      case 'session-idle': {
        if (ended || completedSteps.length === 0) return;
        ended = true;
        const totalUsage = completedSteps.reduce(
          (total, step) => addLanguageModelUsage(total, step.usage),
          createNullLanguageModelUsage(),
        );
        const finalStep = completedSteps[completedSteps.length - 1];
        await invokeCallback({
          callback: callbacks.onEnd,
          event: {
            callId,
            stepNumber: finalStep.stepNumber,
            model: finalStep.model,
            toolsContext: finalStep.toolsContext,
            runtimeContext: finalStep.runtimeContext,
            content: completedSteps.flatMap(step => step.content),
            text: finalStep.text,
            reasoning: finalStep.reasoning,
            reasoningText: finalStep.reasoningText,
            files: completedSteps.flatMap(step => step.files),
            sources: completedSteps.flatMap(step => step.sources),
            toolCalls: completedSteps.flatMap(step => step.toolCalls),
            staticToolCalls: completedSteps.flatMap(
              step => step.staticToolCalls,
            ),
            dynamicToolCalls: completedSteps.flatMap(
              step => step.dynamicToolCalls,
            ),
            toolResults: completedSteps.flatMap(step => step.toolResults),
            staticToolResults: completedSteps.flatMap(
              step => step.staticToolResults,
            ),
            dynamicToolResults: completedSteps.flatMap(
              step => step.dynamicToolResults,
            ),
            finishReason: finalStep.finishReason,
            rawFinishReason: finalStep.rawFinishReason,
            stoppedBy: part.stoppedBy,
            usage: finalStep.usage,
            totalUsage,
            warnings: completedSteps.flatMap(step => step.warnings ?? []),
            request: finalStep.request,
            response: finalStep.response,
            providerMetadata: finalStep.providerMetadata,
            responseMessages: completedSteps.flatMap(
              step => step.response.messages,
            ),
            steps: [...completedSteps],
            finalStep,
          },
        });
        return;
      }
    }

    const toolExecutionMs = extractToolExecutionMs(part);
    const translated = await translateStreamPart({
      part,
      tools,
      builtinTools,
    });
    for (const translatedPart of translated) {
      if (translatedPart.type !== 'error' && translatedPart.type !== 'raw') {
        await ensureStepOpen();
        stepParts.push({
          part: translatedPart,
          startId,
          key,
          timestamp,
          pid,
          toolExecutionMs,
        });
      }
    }
  }

  return {
    observe({ part, startId, key, timestamp, pid }) {
      const resolvedTimestamp = timestamp ?? nowTimestamp();
      const resolvedPid = pid ?? PROCESS_ID;
      pending = pending.then(() =>
        handlePart({
          part,
          startId,
          key,
          timestamp: resolvedTimestamp,
          pid: resolvedPid,
        }),
      );
    },

    retract({ startIds }) {
      const copy = [...startIds];
      const timestamp = nowTimestamp();
      pending = pending.then(() =>
        handlePart({
          part: { type: 'retract', startIds: copy },
          timestamp,
          pid: PROCESS_ID,
        }),
      );
    },

    async flush() {
      await pending;
    },
  };
}
