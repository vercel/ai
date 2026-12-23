import type { SerializableValue } from '@ai-sdk/provider';
import { fromHarnessV2UserMessage } from './user-message';
import {
  asArray,
  type Context,
  type InferToolSetContext,
  type ModelMessage,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import type { World } from '@workflow/world';
import type {
  CallWarning,
  ContentPart,
  DurableTelemetryContext,
  OutputInterface as Output,
  StepResult,
  Telemetry,
  TelemetryOptions,
  TextStreamPart,
  ToolExecutionEndEvent,
  ToolExecutionStartEvent,
  TypedToolCall,
  TypedToolError,
  TypedToolResult,
} from 'ai';
import {
  asLanguageModelUsage,
  createTelemetryDispatcher,
  DefaultStepResult,
} from 'ai/internal';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type { HarnessV2FinishReason } from '../../../v2/harness-v2-stream-part';
import type { HarnessAgentSession } from '../harness-agent-session';
import type { HarnessAgentLog, HarnessAgentLogTurn } from './create-log';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import {
  decodeStreamRecords,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';
import {
  translateCallWarning,
  translateFinishReason,
  translateStreamPart,
} from './translate-stream-part';
import {
  computeStepPerformance,
  extractToolExecutionMs,
  type StepPerformanceRecord,
  type TimestampedAnchor,
} from './step-performance';

/**
 * Returns whether at least one telemetry integration (per-agent or globally
 * registered via `registerTelemetry()`) is active for the given options.
 */
export function hasActiveTelemetry(options: {
  /**
   * Agent telemetry options.
   */
  telemetry?: TelemetryOptions;
}): boolean {
  if (options.telemetry?.isEnabled === false) return false;
  const dispatcher = createTelemetryDispatcher({
    telemetry: options.telemetry,
  });
  return (
    dispatcher.onStart != null ||
    dispatcher.onStepStart != null ||
    dispatcher.onLanguageModelCallStart != null ||
    dispatcher.onLanguageModelCallEnd != null ||
    dispatcher.onToolExecutionStart != null ||
    dispatcher.onToolExecutionEnd != null ||
    dispatcher.onStepEnd != null ||
    dispatcher.onEnd != null ||
    dispatcher.onAbort != null ||
    dispatcher.onError != null
  );
}

/**
 * Finds the latest prompt submission belonging to a turn.
 */
function findTurnPromptSubmission(options: {
  /**
   * Turn to inspect.
   */
  turn: HarnessAgentLogTurn;
}) {
  const { turn } = options;
  for (let index = turn.submissions.length - 1; index >= 0; index--) {
    const submission = turn.submissions[index];
    if (submission?.data.type === 'prompt') {
      return submission.data;
    }
  }
}

/**
 * Returns a shallow copy of `context` containing only top-level keys explicitly
 * allowlisted (`true`) in `includeContext`.
 */
function filterTelemetryContext(options: {
  context: Context;
  includeContext?: Record<string, boolean | undefined>;
}): Context {
  const { context, includeContext } = options;
  const result: Context = Object.create(null);
  if (context == null || includeContext == null) {
    return result;
  }
  for (const [key, value] of Object.entries(context)) {
    if (Object.hasOwn(includeContext, key) && includeContext[key] === true) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Returns a copy of `toolsContext` whose per-tool contexts contain only keys
 * explicitly allowlisted in `includeToolsContext`.
 */
function filterTelemetryToolsContext(options: {
  toolsContext: InferToolSetContext<ToolSet>;
  includeToolsContext?: Record<
    string,
    Record<string, boolean | undefined> | undefined
  >;
}): InferToolSetContext<ToolSet> {
  const { toolsContext, includeToolsContext } = options;
  const result: Record<string, Context> = Object.create(null);
  if (includeToolsContext == null) {
    return result;
  }
  for (const [toolName, toolContext] of Object.entries(toolsContext)) {
    const includeToolContext = Object.hasOwn(includeToolsContext, toolName)
      ? includeToolsContext[toolName]
      : undefined;
    result[toolName] = filterTelemetryContext({
      context: toolContext as Context,
      includeContext: includeToolContext,
    });
  }
  return result;
}

/**
 * Captures durable telemetry context for any per-agent integration implementing
 * `experimental_durable.captureContext` at turn start and persists it on the
 * session log (idempotent per `turnId`).
 */
export async function captureTurnTelemetryContext(options: {
  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Turn ID being started.
   */
  turnId: string;

  /**
   * Harness identifier.
   */
  harnessId: string;

  /**
   * Agent telemetry options.
   */
  telemetry?: TelemetryOptions;

  /**
   * Full tool set (built-in + host).
   */
  tools: ToolSet;

  /**
   * Optional structured output specification.
   */
  output?: Output;

  /**
   * Normalized HTTP headers, if configured.
   */
  headers?: Readonly<Record<string, string>>;

  /**
   * Host-only runtime context for the turn.
   */
  runtimeContext: Context;

  /**
   * Host-only tools context for the turn.
   */
  toolsContext: InferToolSetContext<ToolSet>;
}): Promise<void> {
  const {
    log,
    turnId,
    harnessId,
    telemetry,
    tools,
    output,
    headers,
    runtimeContext,
    toolsContext,
  } = options;
  if (telemetry?.isEnabled === false || telemetry?.integrations == null) {
    return;
  }
  if (log.getTurnTelemetryContext({ turnId }) != null) {
    return;
  }

  const integrations: Array<Telemetry> = asArray(telemetry.integrations);
  if (!integrations.some(i => i.experimental_durable?.captureContext != null)) {
    return;
  }

  const turn = log.getTurns().find(item => item.start.data.turnId === turnId);
  const promptSubmission =
    turn != null ? findTurnPromptSubmission({ turn }) : undefined;
  const settings = promptSubmission?.settings;
  const messages: Array<ModelMessage> =
    promptSubmission != null
      ? [fromHarnessV2UserMessage({ message: promptSubmission.message })]
      : [];

  const filteredRuntimeContext = filterTelemetryContext({
    context: runtimeContext,
    includeContext: telemetry.includeRuntimeContext,
  });
  const filteredToolsContext = filterTelemetryToolsContext({
    toolsContext,
    includeToolsContext: telemetry.includeToolsContext,
  });

  const contexts: Array<SerializableValue | null> = [];
  for (const integration of integrations) {
    const capture = integration.experimental_durable?.captureContext;
    if (capture == null) {
      contexts.push(null);
      continue;
    }
    try {
      const captured = await capture({
        callId: turnId,
        operationId: 'ai.harness',
        provider: `harness:${harnessId}`,
        modelId: settings?.model ?? harnessId,
        tools,
        toolChoice: undefined,
        activeTools: Object.keys(tools),
        toolOrder: [],
        maxRetries: 0,
        timeout: undefined,
        headers,
        providerOptions: undefined,
        output,
        toolsContext: filteredToolsContext,
        runtimeContext: filteredRuntimeContext,
        instructions: settings?.instructions,
        messages,
        functionId: telemetry.functionId,
        recordInputs: telemetry.recordInputs,
        recordOutputs: telemetry.recordOutputs,
      });
      contexts.push(captured ?? null);
    } catch {
      contexts.push(null);
    }
  }

  try {
    await log.append({
      type: 'telemetry-context',
      id: `telemetry-context:${turnId}`,
      data: {
        turnId,
        callId: turnId,
        contexts,
      },
    });
  } catch {
    // Telemetry persistence failures must never break agent execution.
  }
}

/**
 * Reconstructs a finished turn's lifecycle events (with original timestamps,
 * excluding retracted effect attempts) from the session's World stream and
 * dispatches them in canonical order to all active `Telemetry` integrations
 * via `createTelemetryDispatcher`.
 *
 * Never throws: integration failures are isolated so telemetry errors never
 * fail agent work.
 */
export async function reportFinishedTurnTelemetry(options: {
  /**
   * World that stores the session stream.
   */
  world: World;

  /**
   * Session whose turn finished.
   */
  session: HarnessAgentSession;

  /**
   * Storage encryption for the session.
   */
  encryption: HarnessAgentStorageEncryption;

  /**
   * Engine log of the session.
   */
  log: HarnessAgentLog;

  /**
   * Turn ID that just finished.
   */
  turnId: string;

  /**
   * Finish reason of the turn.
   */
  finishReason: HarnessV2FinishReason;

  /**
   * Error recorded on the turn, if any.
   */
  error?: unknown;

  /**
   * Harness identifier.
   */
  harnessId: string;

  /**
   * Agent telemetry options.
   */
  telemetry?: TelemetryOptions;

  /**
   * Full tool set (built-in + host).
   */
  tools: ToolSet;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Optional structured output specification.
   */
  output?: Output;

  /**
   * Normalized HTTP headers, if configured.
   */
  headers?: Readonly<Record<string, string>>;

  /**
   * Resolves per-turn host-only `runtimeContext` and `toolsContext`.
   */
  resolveTurnContext: (options: {
    submissionIds?: readonly string[];
  }) => Promise<{
    runtimeContext: Context;
    toolsContext: InferToolSetContext<ToolSet>;
  }>;
}): Promise<void> {
  const {
    world,
    session,
    encryption,
    log,
    turnId,
    finishReason,
    error,
    harnessId,
    telemetry,
    tools,
    builtinTools,
    output,
    headers,
    resolveTurnContext,
  } = options;

  if (!hasActiveTelemetry({ telemetry })) return;

  const records: Array<HarnessAgentStreamPartRecord> = [];
  const decoder = new TextDecoder();
  let cursor: string | undefined;
  try {
    for (;;) {
      const page = await world.streams.getChunks(
        session.runId,
        session.getStreamName(),
        { limit: 1000, cursor },
      );
      for (const chunk of page.data) {
        const decoded = await decodeStreamRecords({
          encryption,
          text: decoder.decode(chunk.data),
        });
        records.push(...decoded);
      }
      if (!page.hasMore || page.cursor == null) break;
      cursor = page.cursor;
    }
  } catch {
    return;
  }

  const startKey = `turn-start:${turnId}`;
  const finishKey = `finish-turn:${turnId}`;
  const startIndex = records.findIndex(record => record.key === startKey);
  const finishIndex = records.findIndex(record => record.key === finishKey);
  const turnRecords =
    startIndex >= 0
      ? records.slice(
          startIndex,
          finishIndex >= startIndex ? finishIndex + 1 : undefined,
        )
      : records;

  const retracted = new Set<string>();
  for (const record of turnRecords) {
    if (record.part.type === 'retract') {
      for (const startId of record.part.startIds) {
        retracted.add(startId);
      }
    }
  }

  const turn = log.getTurns().find(item => item.start.data.turnId === turnId);
  const promptSubmission =
    turn != null ? findTurnPromptSubmission({ turn }) : undefined;
  const settings = promptSubmission?.settings;
  const turnMessages: Array<ModelMessage> =
    promptSubmission != null
      ? [fromHarnessV2UserMessage({ message: promptSubmission.message })]
      : [];
  const submissionIds = turn?.submissions.map(item => item.id);

  let runtimeContext: Context = {};
  let toolsContext: InferToolSetContext<ToolSet> = {};
  try {
    const resolved = await resolveTurnContext({ submissionIds });
    runtimeContext = filterTelemetryContext({
      context: resolved.runtimeContext,
      includeContext: telemetry?.includeRuntimeContext,
    });
    toolsContext = filterTelemetryToolsContext({
      toolsContext: resolved.toolsContext,
      includeToolsContext: telemetry?.includeToolsContext,
    });
  } catch {
    // Fall back to empty contexts if resolution fails.
  }

  const persistedContext = log.getTurnTelemetryContext({ turnId });
  const callId = persistedContext?.callId ?? turnId;
  const provider = `harness:${harnessId}`;
  const activeToolNames = Object.keys(tools);

  const localIntegrations =
    telemetry?.integrations != null ? asArray(telemetry.integrations) : null;
  const dispatchTargets: Array<{
    dispatcher: ReturnType<typeof createTelemetryDispatcher>;
    capturedRun?: DurableTelemetryContext;
  }> =
    localIntegrations != null
      ? localIntegrations.map((integration, index) => ({
          dispatcher: createTelemetryDispatcher({
            telemetry: { ...telemetry, integrations: [integration] },
          }),
          capturedRun:
            (persistedContext?.contexts?.[index] as
              | DurableTelemetryContext
              | null
              | undefined) ?? undefined,
        }))
      : [{ dispatcher: createTelemetryDispatcher({ telemetry }) }];

  for (const { dispatcher, capturedRun } of dispatchTargets) {
    try {
      await replayTurnToDispatcher({
        dispatcher,
        capturedRun,
        turnRecords,
        retracted,
        callId,
        provider,
        initialModelId: settings?.model ?? harnessId,
        instructions: settings?.instructions,
        turnMessages,
        tools,
        activeToolNames,
        builtinTools,
        output,
        headers,
        runtimeContext,
        toolsContext,
        finishReason,
        error,
      });
    } catch {
      // Isolate integration failures so one broken integration never blocks others.
    }
  }
}

/**
 * Replays one turn's non-retracted stream records into a single
 * `TelemetryDispatcher` in canonical AI SDK lifecycle order.
 */
async function replayTurnToDispatcher(options: {
  /**
   * Target telemetry dispatcher.
   */
  dispatcher: ReturnType<typeof createTelemetryDispatcher>;

  /**
   * Captured `DurableTelemetryContext` for this integration, if any.
   */
  capturedRun?: DurableTelemetryContext;

  /**
   * Stream records belonging to the turn.
   */
  turnRecords: ReadonlyArray<HarnessAgentStreamPartRecord>;

  /**
   * Set of retracted attempt start IDs.
   */
  retracted: ReadonlySet<string>;

  /**
   * Stable call ID for the turn.
   */
  callId: string;

  /**
   * Provider string (`harness:<id>`).
   */
  provider: string;

  /**
   * Initial model ID before any `stream-start` overrides it.
   */
  initialModelId: string;

  /**
   * Turn instructions, if any.
   */
  instructions?: string;

  /**
   * Turn prompt messages.
   */
  turnMessages: Array<ModelMessage>;

  /**
   * Full tool set (built-in + host).
   */
  tools: ToolSet;

  /**
   * Active tool names for the turn.
   */
  activeToolNames: Array<string>;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Optional structured output specification.
   */
  output?: Output;

  /**
   * Normalized HTTP headers, if configured.
   */
  headers?: Readonly<Record<string, string>>;

  /**
   * Turn runtime context.
   */
  runtimeContext: Context;

  /**
   * Turn tools context.
   */
  toolsContext: InferToolSetContext<ToolSet>;

  /**
   * Turn finish reason.
   */
  finishReason: HarnessV2FinishReason;

  /**
   * Turn error, if any.
   */
  error?: unknown;
}): Promise<void> {
  const {
    dispatcher,
    capturedRun,
    turnRecords,
    retracted,
    callId,
    provider,
    initialModelId,
    instructions,
    turnMessages,
    tools,
    activeToolNames,
    builtinTools,
    output,
    headers,
    runtimeContext,
    toolsContext,
    finishReason,
    error,
  } = options;

  let modelId = initialModelId;
  let stepNumber = 0;
  let stepOpen = false;
  let stepStart: TimestampedAnchor | undefined =
    turnRecords[0]?.timestamp != null
      ? { timestamp: turnRecords[0].timestamp, pid: turnRecords[0].pid }
      : undefined;
  let stepWarnings: Array<CallWarning> = [];
  let stepParts: Array<{
    part: TextStreamPart<ToolSet>;
    timestamp: number;
    toolExecutionMs?: number;
  }> = [];
  let stepPerformanceRecords: Array<StepPerformanceRecord> = [];
  const completedSteps: Array<StepResult<ToolSet>> = [];

  const startTimestamp = turnRecords[0]?.timestamp ?? Date.now();
  const startMeta: {
    timestamp: number;
    durableContext?: { run: DurableTelemetryContext; phase: 'replay' };
  } = { timestamp: startTimestamp };
  if (capturedRun != null) {
    startMeta.durableContext = { run: capturedRun, phase: 'replay' };
  }
  await dispatcher.onStart?.(
    Object.assign(
      {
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
        toolsContext,
        runtimeContext,
        instructions,
        messages: turnMessages,
      },
      startMeta,
    ),
  );

  async function ensureStepOpen(timestamp: number): Promise<void> {
    if (stepOpen) return;
    stepOpen = true;
    await dispatcher.onStepStart?.(
      Object.assign(
        {
          callId,
          stepNumber,
          provider,
          modelId,
          instructions,
          messages: turnMessages,
          tools,
          toolChoice: undefined,
          activeTools: activeToolNames,
          toolOrder: [],
          providerOptions: undefined,
          output,
          steps: [...completedSteps],
          toolsContext,
          runtimeContext,
        },
        { timestamp },
      ),
    );
    await dispatcher.onLanguageModelCallStart?.(
      Object.assign(
        {
          callId,
          stepNumber,
          provider,
          modelId,
          instructions,
          messages: turnMessages,
          tools: undefined,
        },
        { timestamp },
      ),
    );
  }

  for (const record of turnRecords) {
    if (record.startId != null && retracted.has(record.startId)) continue;
    const { part } = record;
    const timestamp = record.timestamp ?? Date.now();

    switch (part.type) {
      case 'start-turn':
        if (record.timestamp != null) {
          stepStart = { timestamp: record.timestamp, pid: record.pid };
        }
        continue;

      case 'yield':
      case 'session-idle':
        stepPerformanceRecords.push({
          suspension: part.type,
          timestamp: record.timestamp,
          pid: record.pid,
        });
        continue;

      case 'retract':
      case 'prompt-message':
      case 'steering-message':
        continue;

      case 'stream-start':
        if (part.modelId != null) {
          modelId = part.modelId;
        }
        if (part.warnings != null) {
          stepWarnings.push(
            ...part.warnings.map(warning => translateCallWarning({ warning })),
          );
        }
        continue;

      case 'reset-step':
        stepParts = [];
        stepPerformanceRecords = [];
        stepWarnings = [];
        if (record.timestamp != null) {
          stepStart = { timestamp: record.timestamp, pid: record.pid };
        }
        continue;

      case 'finish-step': {
        const content: Array<ContentPart<ToolSet>> = [];
        const textParts = new Map<string, { type: 'text'; text: string }>();
        const reasoningParts = new Map<
          string,
          { type: 'reasoning'; text: string }
        >();
        const toolCallsById = new Map<
          string,
          { toolCall: TypedToolCall<ToolSet>; startedAt: number }
        >();
        const toolExecutions: Array<{
          toolCall: TypedToolCall<ToolSet>;
          toolOutput: TypedToolResult<ToolSet> | TypedToolError<ToolSet>;
          startedAt: number;
          endedAt: number;
          producerToolExecutionMs?: number;
        }> = [];

        for (const entry of stepParts) {
          const item = entry.part;
          switch (item.type) {
            case 'text-start': {
              const textEntry = { type: 'text' as const, text: '' };
              textParts.set(item.id, textEntry);
              content.push(textEntry);
              break;
            }
            case 'text-delta': {
              let textEntry = textParts.get(item.id);
              if (textEntry == null) {
                textEntry = { type: 'text' as const, text: '' };
                textParts.set(item.id, textEntry);
                content.push(textEntry);
              }
              textEntry.text += item.text;
              break;
            }
            case 'reasoning-start': {
              const reasoningEntry = { type: 'reasoning' as const, text: '' };
              reasoningParts.set(item.id, reasoningEntry);
              content.push(reasoningEntry);
              break;
            }
            case 'reasoning-delta': {
              let reasoningEntry = reasoningParts.get(item.id);
              if (reasoningEntry == null) {
                reasoningEntry = { type: 'reasoning' as const, text: '' };
                reasoningParts.set(item.id, reasoningEntry);
                content.push(reasoningEntry);
              }
              reasoningEntry.text += item.text;
              break;
            }
            case 'file':
              content.push({ type: 'file', file: item.file });
              break;
            case 'source':
              content.push(item);
              break;
            case 'tool-approval-request':
              content.push(item);
              break;
            case 'tool-call':
              content.push(item);
              toolCallsById.set(item.toolCallId, {
                toolCall: item,
                startedAt: entry.timestamp,
              });
              break;
            case 'tool-result': {
              if (item.preliminary) break;
              content.push(item);
              const callEntry = toolCallsById.get(item.toolCallId);
              if (callEntry != null) {
                toolExecutions.push({
                  toolCall: callEntry.toolCall,
                  toolOutput: item,
                  startedAt: callEntry.startedAt,
                  endedAt: entry.timestamp,
                  producerToolExecutionMs: entry.toolExecutionMs,
                });
              }
              break;
            }
            case 'tool-error': {
              content.push(item);
              const callEntry = toolCallsById.get(item.toolCallId);
              if (callEntry != null) {
                toolExecutions.push({
                  toolCall: callEntry.toolCall,
                  toolOutput: item,
                  startedAt: callEntry.startedAt,
                  endedAt: entry.timestamp,
                  producerToolExecutionMs: entry.toolExecutionMs,
                });
              }
              break;
            }
          }
        }

        const modelCallContent = content.filter(
          item =>
            item.type === 'text' ||
            item.type === 'reasoning' ||
            item.type === 'file' ||
            item.type === 'source' ||
            item.type === 'tool-call',
        );
        const translatedStepFinish = translateFinishReason({
          finishReason: part.finishReason,
        });
        const stepUsage = asLanguageModelUsage(part.usage);
        const providerMetadata = part.harnessMetadata;
        const stepEnd: TimestampedAnchor = {
          timestamp,
          pid: record.pid,
        };
        const computed = computeStepPerformance({
          stepStart,
          stepEnd,
          records: stepPerformanceRecords,
          usage: stepUsage,
        });
        const performance = part.performance ?? computed.performance;
        const stepStartTimestamp =
          computed.stepStartTimestamp ?? stepParts[0]?.timestamp ?? timestamp;
        const responseEndTimestamp = computed.responseEndTimestamp ?? timestamp;

        await ensureStepOpen(stepStartTimestamp);

        await dispatcher.onLanguageModelCallEnd?.(
          Object.assign(
            {
              callId,
              provider,
              modelId,
              finishReason: translatedStepFinish.finishReason,
              usage: stepUsage,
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
                timeBetweenOutputChunksMs:
                  performance.timeBetweenOutputChunksMs,
              },
            },
            { timestamp: responseEndTimestamp },
          ),
        );

        for (const execution of toolExecutions) {
          const toolExecutionMs =
            execution.producerToolExecutionMs ??
            performance.toolExecutionMs[execution.toolCall.toolCallId] ??
            Math.max(0, execution.endedAt - execution.startedAt);
          const startedAt =
            execution.producerToolExecutionMs != null
              ? Math.max(0, execution.endedAt - toolExecutionMs)
              : execution.startedAt;
          await dispatcher.onToolExecutionStart?.({
            callId,
            messages: turnMessages,
            toolCall: execution.toolCall,
            toolContext: undefined,
            timestamp: startedAt,
          } as ToolExecutionStartEvent);
          await dispatcher.onToolExecutionEnd?.({
            callId,
            messages: turnMessages,
            toolCall: execution.toolCall,
            toolContext: undefined,
            toolOutput: execution.toolOutput,
            toolExecutionMs,
            timestamp: execution.endedAt,
          } as ToolExecutionEndEvent);
        }

        const step = new DefaultStepResult<ToolSet>({
          callId,
          stepNumber,
          provider,
          modelId,
          runtimeContext,
          toolsContext,
          content,
          finishReason: translatedStepFinish.finishReason,
          rawFinishReason: translatedStepFinish.rawFinishReason,
          usage: stepUsage,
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
        await dispatcher.onStepEnd?.(Object.assign(step, { timestamp }));
        stepOpen = false;
        stepNumber += 1;
        stepParts = [];
        stepPerformanceRecords = [];
        stepWarnings = [];
        stepStart = stepEnd;
        continue;
      }

      case 'finish-turn': {
        if (finishReason.raw === 'cancelled') {
          if (!stepOpen && stepParts.length > 0) {
            const hasSuspension = stepPerformanceRecords.some(
              entry => entry.suspension != null,
            );
            await ensureStepOpen(
              hasSuspension
                ? stepParts[0].timestamp
                : (stepStart?.timestamp ?? stepParts[0].timestamp),
            );
          }
          await dispatcher.onAbort?.(
            Object.assign(
              {
                callId,
                steps: [...completedSteps],
              },
              { timestamp },
            ),
          );
          return;
        }
        if (finishReason.unified === 'error') {
          if (!stepOpen && stepParts.length > 0) {
            const hasSuspension = stepPerformanceRecords.some(
              entry => entry.suspension != null,
            );
            await ensureStepOpen(
              hasSuspension
                ? stepParts[0].timestamp
                : (stepStart?.timestamp ?? stepParts[0].timestamp),
            );
          }
          await dispatcher.onError?.({
            callId,
            error: error ?? new Error('HarnessAgent: turn failed.'),
            timestamp,
          });
          return;
        }
        if (completedSteps.length === 0) return;
        const usage = asLanguageModelUsage(part.totalUsage);
        const finalStep = completedSteps[completedSteps.length - 1];
        await dispatcher.onEnd?.(
          Object.assign(
            {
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
              stoppedBy: 'model' as const,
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
            { timestamp },
          ),
        );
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
        stepParts.push({ part: translatedPart, timestamp, toolExecutionMs });
        stepPerformanceRecords.push({
          part: translatedPart,
          timestamp: record.timestamp,
          pid: record.pid,
          key: record.key,
          toolExecutionMs,
        });
      }
    }
  }
}
