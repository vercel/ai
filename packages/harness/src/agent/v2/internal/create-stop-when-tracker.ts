import {
  generateId,
  type Context,
  type InferToolSetContext,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import type { World } from '@workflow/world';
import type {
  CallWarning,
  ContentPart,
  ProviderMetadata,
  StepResult,
  StopCondition,
  TextStreamPart,
} from 'ai';
import { asLanguageModelUsage, DefaultStepResult } from 'ai/internal';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type {
  HarnessV2FinishReason,
  HarnessV2Usage,
} from '../../../v2/harness-v2-stream-part';
import type { HarnessAgentSession } from '../harness-agent-session';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import {
  decodeStreamRecords,
  type HarnessAgentStreamPart,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';
import {
  translateCallWarning,
  translateFinishReason,
  translateStreamPart,
} from './translate-stream-part';

/**
 * Tracks completed `StepResult`s for the current API response slice and
 * evaluates `stopWhen` conditions after each newly recorded step.
 */
export type HarnessV2StopWhenTracker = {
  /**
   * Observes a stream part emitted by the drive (in exact causal order).
   */
  observe(options: {
    /**
     * Emitted stream part.
     */
    part: HarnessAgentStreamPart;

    /**
     * Effect attempt start ID that produced the part, if any.
     */
    startId?: string;
  }): void;

  /**
   * Retracts stream parts belonging to interrupted effect attempts.
   */
  retract(options: {
    /**
     * Attempt start IDs whose output was retracted.
     */
    startIds: readonly string[];
  }): void;

  /**
   * Evaluates `stopConditions` after a newly recorded step.
   *
   * Terminal steps (`finishReason.unified !== 'tool-calls'`) are never stopped
   * early and always return `false`.
   */
  evaluateAfterFinishStep(options: {
    /**
     * Finish reason of the just-recorded step.
     */
    finishReason: HarnessV2FinishReason;

    /**
     * Usage of the just-recorded step.
     */
    usage: HarnessV2Usage;
  }): Promise<boolean>;
};

/**
 * Mutable content collector used while assembling a step's `ContentPart` array.
 */
type StepContent<TOOLS extends ToolSet> = {
  /**
   * Collected content parts in order.
   */
  content: Array<ContentPart<TOOLS>>;
  /**
   * Active text parts indexed by stream part ID.
   */
  textParts: Map<
    string,
    {
      /**
       * Text part discriminant.
       */
      type: 'text';
      /**
       * Accumulated text content.
       */
      text: string;
    }
  >;
  /**
   * Active reasoning parts indexed by stream part ID.
   */
  reasoningParts: Map<
    string,
    {
      /**
       * Reasoning part discriminant.
       */
      type: 'reasoning';
      /**
       * Accumulated reasoning content.
       */
      text: string;
    }
  >;
};

/**
 * Creates a zeroed `StepResultPerformance` summary for synthetic step results.
 */
function createEmptyPerformance() {
  return {
    responseTimeMs: 0,
    effectiveOutputTokensPerSecond: 0,
    effectiveTotalTokensPerSecond: 0,
    outputTokensPerSecond: undefined,
    inputTokensPerSecond: undefined,
    timeToFirstTokenMs: undefined,
    timeToFirstOutputMs: undefined,
    timeToFirstTextMs: undefined,
    stepTimeMs: 0,
    toolExecutionMs: {},
  };
}

/**
 * Creates an empty `StepContent` collector.
 */
function createStepContent<TOOLS extends ToolSet>(): StepContent<TOOLS> {
  return {
    content: [],
    textParts: new Map(),
    reasoningParts: new Map(),
  };
}

/**
 * Appends a single translated `TextStreamPart` to a step's content collector.
 */
function appendPartToStepContent<TOOLS extends ToolSet>(options: {
  /**
   * Target step content collector.
   */
  collector: StepContent<TOOLS>;
  /**
   * Translated AI SDK stream part.
   */
  part: TextStreamPart<TOOLS>;
}): void {
  const { collector, part } = options;
  switch (part.type) {
    case 'text-start': {
      const entry = { type: 'text' as const, text: '' };
      collector.textParts.set(part.id, entry);
      collector.content.push(entry);
      return;
    }
    case 'text-delta': {
      let entry = collector.textParts.get(part.id);
      if (entry == null) {
        entry = { type: 'text' as const, text: '' };
        collector.textParts.set(part.id, entry);
        collector.content.push(entry);
      }
      entry.text += part.text;
      return;
    }
    case 'reasoning-start': {
      const entry = { type: 'reasoning' as const, text: '' };
      collector.reasoningParts.set(part.id, entry);
      collector.content.push(entry);
      return;
    }
    case 'reasoning-delta': {
      let entry = collector.reasoningParts.get(part.id);
      if (entry == null) {
        entry = { type: 'reasoning' as const, text: '' };
        collector.reasoningParts.set(part.id, entry);
        collector.content.push(entry);
      }
      entry.text += part.text;
      return;
    }
    case 'file':
      collector.content.push({ type: 'file', file: part.file });
      return;
    case 'source':
      collector.content.push(part);
      return;
    case 'tool-call':
    case 'tool-error':
    case 'tool-approval-request':
      collector.content.push(part);
      return;
    case 'tool-output-denied':
      return;
    case 'tool-result':
      if (!part.preliminary) {
        collector.content.push(part);
      }
      break;
  }
}

/**
 * Creates a tracker that builds `StepResult`s from drive stream parts and
 * evaluates `stopConditions` at each newly recorded step boundary.
 */
export function createStopWhenTracker<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
>(options: {
  /**
   * Normalized stop conditions from `HarnessAgentSettings.stopWhen`.
   */
  stopConditions: ReadonlyArray<StopCondition<TOOLS, RUNTIME_CONTEXT>>;

  /**
   * Harness identifier (used for `model.provider` and default `model.modelId`).
   */
  harnessId: string;

  /**
   * Full tool set (built-in + host) for translating stream parts.
   */
  tools: TOOLS;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Steps already recorded in earlier drives of the same API response (e.g.
   * before a serverless deadline yield).
   */
  initialSteps?: ReadonlyArray<StepResult<TOOLS, RUNTIME_CONTEXT>>;

  /**
   * Resolves the active turn's host-only `runtimeContext` and `toolsContext`.
   */
  resolveTurnContext: (options: {
    submissionIds?: readonly string[];
  }) => Promise<{
    runtimeContext: RUNTIME_CONTEXT;
    toolsContext: InferToolSetContext<TOOLS>;
  }>;
}): HarnessV2StopWhenTracker {
  const {
    stopConditions,
    harnessId,
    tools,
    builtinTools,
    initialSteps = [],
    resolveTurnContext,
  } = options;
  const provider = `harness:${harnessId}`;

  const steps: Array<StepResult<TOOLS, RUNTIME_CONTEXT>> = [...initialSteps];
  let pending: Promise<void> = Promise.resolve();
  let modelId = harnessId;
  let stepWarnings: Array<CallWarning> = [];
  let stepParts: Array<{
    part: TextStreamPart<TOOLS>;
    startId?: string;
  }> = [];
  const retracted = new Set<string>();
  let currentRuntimeContext = {} as RUNTIME_CONTEXT;
  let currentToolsContext = {} as InferToolSetContext<TOOLS>;
  let contextResolved = false;

  async function ensureContext(submissionIds?: readonly string[]) {
    if (contextResolved && submissionIds == null) return;
    const resolved = await resolveTurnContext({ submissionIds });
    currentRuntimeContext = resolved.runtimeContext;
    currentToolsContext = resolved.toolsContext;
    contextResolved = true;
  }

  function enqueue(work: () => Promise<void>): void {
    pending = pending.then(work);
  }

  async function processPart(options: {
    part: HarnessAgentStreamPart;
    startId?: string;
  }): Promise<void> {
    const { part, startId } = options;
    if (startId != null && retracted.has(startId)) return;

    switch (part.type) {
      case 'start-turn':
        stepParts = [];
        stepWarnings = [];
        contextResolved = false;
        await ensureContext(part.submissionIds);
        return;

      case 'stream-start':
        if (part.modelId != null) {
          modelId = part.modelId;
        }
        if (part.warnings != null) {
          stepWarnings.push(
            ...part.warnings.map(warning => translateCallWarning({ warning })),
          );
        }
        return;

      case 'reset-step':
        stepParts = [];
        stepWarnings = [];
        return;

      case 'yield':
      case 'finish-turn':
      case 'session-idle':
      case 'finish-step':
        return;
    }

    const translated = await translateStreamPart({
      part,
      tools,
      builtinTools,
    });
    for (const translatedPart of translated) {
      if (translatedPart.type !== 'error' && translatedPart.type !== 'raw') {
        stepParts.push({ part: translatedPart, startId });
      }
    }
  }

  function processRetract(startIds: readonly string[]): void {
    const newlyRetracted = new Set<string>();
    for (const startId of startIds) {
      retracted.add(startId);
      newlyRetracted.add(startId);
    }
    if (stepParts.length === 0) return;
    stepParts = stepParts.filter(
      entry => entry.startId == null || !newlyRetracted.has(entry.startId),
    );
  }

  return {
    observe({ part, startId }) {
      enqueue(() => processPart({ part, startId }));
    },

    retract({ startIds }) {
      enqueue(async () => {
        processRetract(startIds);
      });
    },

    async evaluateAfterFinishStep({ finishReason, usage }) {
      await pending;
      await ensureContext();

      const collector = createStepContent<TOOLS>();
      for (const entry of stepParts) {
        appendPartToStepContent({ collector, part: entry.part });
      }

      const translatedFinish = translateFinishReason({ finishReason });
      const step = new DefaultStepResult<TOOLS, RUNTIME_CONTEXT>({
        callId: generateId(),
        stepNumber: steps.length,
        provider,
        modelId,
        toolsContext: currentToolsContext,
        runtimeContext: currentRuntimeContext,
        content: collector.content,
        finishReason: translatedFinish.finishReason,
        rawFinishReason: translatedFinish.rawFinishReason,
        usage: asLanguageModelUsage(usage),
        performance: {
          ...createEmptyPerformance(),
          stepTimeMs: 0,
          toolExecutionMs: {},
        },
        warnings: stepWarnings,
        request: {},
        response: {
          id: generateId(),
          timestamp: new Date(),
          modelId,
          messages: [],
        },
        providerMetadata: undefined as ProviderMetadata | undefined,
      });

      steps.push(step);
      stepParts = [];
      stepWarnings = [];

      if (finishReason.unified !== 'tool-calls') {
        return false;
      }

      const results = await Promise.all(
        stopConditions.map(condition => condition({ steps })),
      );
      return results.some(Boolean);
    },
  };
}

/**
 * Reconstructs completed `StepResult`s from earlier drives of the current API
 * response (records after the latest `session-idle`), so `stopWhen` evaluates
 * accurately across serverless deadline yields.
 */
export async function reconstructCurrentResponseSteps<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
>(options: {
  /**
   * Storage encryption for the session.
   */
  encryption: HarnessAgentStorageEncryption;

  /**
   * World that stores the session stream.
   */
  world: World;

  /**
   * Session whose stream is inspected.
   */
  session: HarnessAgentSession;

  /**
   * Harness identifier.
   */
  harnessId: string;

  /**
   * Full tool set (built-in + host).
   */
  tools: TOOLS;

  /**
   * Built-in tools declared by the harness adapter.
   */
  builtinTools: HarnessV2BuiltinToolSet;

  /**
   * Resolves per-turn `runtimeContext` and `toolsContext`.
   */
  resolveTurnContext: (options: {
    submissionIds?: readonly string[];
  }) => Promise<{
    runtimeContext: RUNTIME_CONTEXT;
    toolsContext: InferToolSetContext<TOOLS>;
  }>;
}): Promise<Array<StepResult<TOOLS, RUNTIME_CONTEXT>>> {
  const {
    encryption,
    world,
    session,
    harnessId,
    tools,
    builtinTools,
    resolveTurnContext,
  } = options;

  const records: Array<HarnessAgentStreamPartRecord> = [];
  const decoder = new TextDecoder();
  let cursor: string | undefined;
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

  let startIndex = 0;
  for (let index = records.length - 1; index >= 0; index--) {
    if (records[index]?.part.type === 'session-idle') {
      startIndex = index + 1;
      break;
    }
  }

  const slice = records.slice(startIndex);
  if (slice.length === 0) return [];

  const provider = `harness:${harnessId}`;
  const steps: Array<StepResult<TOOLS, RUNTIME_CONTEXT>> = [];
  const retracted = new Set<string>();
  for (const record of slice) {
    if (record.part.type === 'retract') {
      for (const startId of record.part.startIds) {
        retracted.add(startId);
      }
    }
  }

  let modelId = harnessId;
  let stepWarnings: Array<CallWarning> = [];
  let stepParts: Array<TextStreamPart<TOOLS>> = [];
  const initialContext = await resolveTurnContext({});
  let currentRuntimeContext = initialContext.runtimeContext;
  let currentToolsContext = initialContext.toolsContext;

  for (const record of slice) {
    if (record.startId != null && retracted.has(record.startId)) continue;
    const { part } = record;
    switch (part.type) {
      case 'retract':
        continue;
      case 'start-turn': {
        stepParts = [];
        stepWarnings = [];
        const resolved = await resolveTurnContext({
          submissionIds: part.submissionIds,
        });
        currentRuntimeContext = resolved.runtimeContext;
        currentToolsContext = resolved.toolsContext;
        continue;
      }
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
        stepWarnings = [];
        continue;
      case 'finish-step': {
        const collector = createStepContent<TOOLS>();
        for (const entry of stepParts) {
          appendPartToStepContent({ collector, part: entry });
        }
        const translatedFinish = translateFinishReason({
          finishReason: part.finishReason,
        });
        steps.push(
          new DefaultStepResult<TOOLS, RUNTIME_CONTEXT>({
            callId: generateId(),
            stepNumber: steps.length,
            provider,
            modelId,
            toolsContext: currentToolsContext,
            runtimeContext: currentRuntimeContext,
            content: collector.content,
            finishReason: translatedFinish.finishReason,
            rawFinishReason: translatedFinish.rawFinishReason,
            usage: asLanguageModelUsage(part.usage),
            performance: {
              ...createEmptyPerformance(),
              stepTimeMs: 0,
              toolExecutionMs: {},
            },
            warnings: stepWarnings,
            request: {},
            response: {
              id: generateId(),
              timestamp: new Date(),
              modelId,
              messages: [],
            },
            providerMetadata: undefined as ProviderMetadata | undefined,
          }),
        );
        stepParts = [];
        stepWarnings = [];
        continue;
      }
      case 'yield':
      case 'finish-turn':
      case 'session-idle':
        continue;
    }

    const translated = await translateStreamPart({
      part,
      tools,
      builtinTools,
    });
    for (const translatedPart of translated) {
      if (translatedPart.type !== 'error' && translatedPart.type !== 'raw') {
        stepParts.push(translatedPart);
      }
    }
  }

  return steps;
}
