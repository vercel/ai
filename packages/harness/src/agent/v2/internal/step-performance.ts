import type { ToolSet } from '@ai-sdk/provider-utils';
import type {
  LanguageModelUsage,
  OutputChunkTimingStats,
  StepResultPerformance,
  TextStreamPart,
} from 'ai';
import {
  asLanguageModelUsage,
  calculateTokensPerSecond,
  isOutputChunk,
} from 'ai/internal';
import type { World } from '@workflow/world';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type { HarnessV2Usage } from '../../../v2/harness-v2-stream-part';
import type { HarnessAgentSession } from '../harness-agent-session';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import {
  decodeStreamRecords,
  type HarnessAgentStreamPart,
  type HarnessAgentStreamPartRecord,
} from './create-stream-writer';
import { translateStreamPart } from './translate-stream-part';

/**
 * Creates a zeroed `StepResultPerformance` summary for steps where intra-process
 * timing data is unavailable.
 */
export function createEmptyStepPerformance(): StepResultPerformance {
  return {
    effectiveOutputTokensPerSecond: 0,
    outputTokensPerSecond: undefined,
    inputTokensPerSecond: undefined,
    effectiveTotalTokensPerSecond: 0,
    stepTimeMs: 0,
    responseTimeMs: 0,
    toolExecutionMs: {},
    timeToFirstOutputMs: undefined,
    timeBetweenOutputChunksMs: undefined,
  };
}

/**
 * Timestamped boundary anchor carrying the `pid` of the process that recorded
 * it.
 */
export type TimestampedAnchor = {
  /**
   * Epoch timestamp in milliseconds.
   */
  readonly timestamp: number;

  /**
   * Process ID of the realm that recorded `timestamp`.
   */
  readonly pid?: string;
};

/**
 * One surviving record of a step used to compute `StepResultPerformance`.
 */
export type StepPerformanceRecord = {
  /**
   * Translated AI SDK stream part, if this record produced one.
   */
  readonly part?: TextStreamPart<ToolSet>;

  /**
   * Engine-only suspension boundary marker used to exclude idle/yield waits
   * from `stepTimeMs` and fallback tool timing.
   */
  readonly suspension?: 'session-idle' | 'yield';

  /**
   * Epoch timestamp in milliseconds when the record was emitted.
   */
  readonly timestamp?: number;

  /**
   * Process ID of the realm that emitted the record.
   */
  readonly pid?: string;

  /**
   * Log key of the record, if any (used to identify client tool results).
   */
  readonly key?: string;

  /**
   * Producer-measured tool execution duration in milliseconds, attached to
   * host, built-in, and MCP tool results/errors executed by the engine.
   */
  readonly toolExecutionMs?: number;
};

/**
 * Computed performance summary and derived boundary timestamps for one step.
 */
export type ComputedStepPerformance = {
  /**
   * Step performance summary for `StepResult.performance`.
   */
  readonly performance: StepResultPerformance;

  /**
   * Step start timestamp for `onStepStart` / `onLanguageModelCallStart`, if
   * known.
   */
  readonly stepStartTimestamp?: number;

  /**
   * Response end timestamp for `onLanguageModelCallEnd` (before tool execution
   * when the step ran tools), if known.
   */
  readonly responseEndTimestamp?: number;

  /**
   * Per-call tool execution durations in milliseconds, keyed by `toolCallId`.
   */
  readonly toolExecutionMsByCallId: Readonly<Record<string, number>>;
};

/**
 * Extracts engine-recorded `toolExecutionMs` from a raw `HarnessAgentStreamPart`
 * when present.
 */
export function extractToolExecutionMs(
  part: HarnessAgentStreamPart,
): number | undefined {
  if (
    (part.type === 'tool-result' || part.type === 'tool-error') &&
    'toolExecutionMs' in part &&
    typeof part.toolExecutionMs === 'number' &&
    Number.isFinite(part.toolExecutionMs)
  ) {
    return part.toolExecutionMs;
  }
  return undefined;
}

/**
 * Sums two optional token counts, returning `undefined` only when both are absent.
 */
function sumTokenCounts(options: {
  tokenCount1?: number;
  tokenCount2?: number;
}): number | undefined {
  const { tokenCount1, tokenCount2 } = options;
  return tokenCount1 == null && tokenCount2 == null
    ? undefined
    : (tokenCount1 ?? 0) + (tokenCount2 ?? 0);
}

/**
 * Returns the non-negative millisecond difference between two anchors recorded
 * by the same process, or `undefined` if either anchor is missing or their
 * `pid`s differ.
 */
function samePidDelta(options: {
  start?: TimestampedAnchor;
  end?: TimestampedAnchor;
}): number | undefined {
  const { start, end } = options;
  if (start == null || end == null) return undefined;
  if (start.pid == null || end.pid == null || start.pid !== end.pid) {
    return undefined;
  }
  return Math.max(0, end.timestamp - start.timestamp);
}

/**
 * Computes the nearest-rank percentile from a non-empty ascending numeric array.
 */
function calculateNearestRankPercentile(options: {
  sortedValues: readonly number[];
  percentile: number;
}): number {
  const { sortedValues, percentile } = options;
  const index = Math.ceil(percentile * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, index))];
}

/**
 * Computes summary timing statistics across inter-chunk gap durations.
 */
function calculateOutputChunkTimingStats(
  timingsMs: readonly number[],
): OutputChunkTimingStats {
  const sortedTimingsMs = [...timingsMs].sort((a, b) => a - b);
  const sum = timingsMs.reduce((acc, value) => acc + value, 0);

  return {
    min: sortedTimingsMs[0],
    p10: calculateNearestRankPercentile({
      sortedValues: sortedTimingsMs,
      percentile: 0.1,
    }),
    median: calculateNearestRankPercentile({
      sortedValues: sortedTimingsMs,
      percentile: 0.5,
    }),
    avg: sum / timingsMs.length,
    p90: calculateNearestRankPercentile({
      sortedValues: sortedTimingsMs,
      percentile: 0.9,
    }),
    max: sortedTimingsMs[sortedTimingsMs.length - 1],
  };
}

/**
 * Returns whether a translated `TextStreamPart` counts as a semantic model
 * output chunk for TTFO and inter-chunk gap calculations.
 */
function isTranslatedOutputChunk(part: TextStreamPart<ToolSet>): boolean {
  switch (part.type) {
    case 'start':
    case 'finish':
    case 'start-step':
    case 'finish-step':
    case 'reset-step':
    case 'abort':
    case 'steering-message':
      return false;
    default:
      return isOutputChunk(part);
  }
}

/**
 * Returns whether a translated part belongs to the model's streamed response
 * rather than post-call tool execution.
 */
function isModelResponsePart(part: TextStreamPart<ToolSet>): boolean {
  if (isTranslatedOutputChunk(part)) {
    return true;
  }
  return (
    part.type === 'text-end' ||
    part.type === 'reasoning-end' ||
    part.type === 'tool-input-end'
  );
}

/**
 * Returns whether a translated part represents a synthetic harness lifecycle
 * event (`compaction` or `file-change`) rather than model output or an
 * executable tool call.
 */
function isSyntheticHarnessToolPart(part: TextStreamPart<ToolSet>): boolean {
  if (
    part.type !== 'tool-call' &&
    part.type !== 'tool-result' &&
    part.type !== 'tool-error'
  ) {
    return false;
  }
  return (
    part.toolCallId.startsWith('harness-compaction-') ||
    part.toolCallId.startsWith('harness-file-change-')
  );
}

/**
 * Returns whether a translated part represents a tool execution outcome.
 */
function isToolOutcomePart(part: TextStreamPart<ToolSet>): boolean {
  return (
    part.type === 'tool-result' ||
    part.type === 'tool-error' ||
    part.type === 'tool-output-denied'
  );
}

/**
 * Computes harness-level `StepResultPerformance` and boundary timestamps from
 * the surviving records of one step.
 *
 * - All timestamp subtractions require matching `pid`s so clock skew between
 *   different processes never produces invalid numbers.
 * - Multi-drive active segments are summed independently per `pid`, which both
 *   excludes approval/client-tool/yield suspension pauses and avoids cross-`pid`
 *   clock subtraction.
 * - Client tools (`client-tool-result:*`) are omitted from `toolExecutionMs` to
 *   match AI SDK Core's `streamText` and `ToolLoopAgent`, which only report
 *   execution time for executable tools.
 */
export function computeStepPerformance(options: {
  /**
   * Step start anchor (`start-turn` for step 0, previous `finish-step` for
   * later steps, or `reset-step`).
   */
  readonly stepStart?: TimestampedAnchor;

  /**
   * Step end anchor (`finish-step`).
   */
  readonly stepEnd?: TimestampedAnchor;

  /**
   * Surviving records of the step in emission order, including suspension
   * markers (`session-idle`, `yield`).
   */
  readonly records: ReadonlyArray<StepPerformanceRecord>;

  /**
   * Normalized language model usage for the step.
   */
  readonly usage: LanguageModelUsage;
}): ComputedStepPerformance {
  const { stepStart, stepEnd, records, usage } = options;

  let effectiveStepStart: TimestampedAnchor | undefined = stepStart;
  let suspendedBeforeFirstOutput = false;

  let firstOutput: TimestampedAnchor | undefined;
  let previousOutput: TimestampedAnchor | undefined;
  const outputChunkGapsMs: number[] = [];

  let seenPostModelToolOutcome = false;
  let lastModelPartBeforeToolOutcome: TimestampedAnchor | undefined;

  const toolCallAnchors = new Map<
    string,
    {
      anchor: TimestampedAnchor;
      suspendedSinceCall: boolean;
    }
  >();
  const toolExecutionMs: Record<string, number> = Object.create(null);

  for (const record of records) {
    if (record.suspension != null) {
      if (firstOutput == null) {
        suspendedBeforeFirstOutput = true;
      }
      for (const entry of toolCallAnchors.values()) {
        entry.suspendedSinceCall = true;
      }
      continue;
    }

    const { part, timestamp, pid } = record;
    if (part == null || isSyntheticHarnessToolPart(part)) continue;

    if (part.type === 'tool-approval-request') {
      const entry = toolCallAnchors.get(part.toolCall.toolCallId);
      if (entry != null) {
        entry.suspendedSinceCall = true;
      }
      continue;
    }

    /*
     * When a step suspends before producing any model output (e.g. waiting for
     * tool approval from the previous step), the model call for this step does
     * not start until after the suspension resolves and any pre-step approved
     * tool outcomes finish. Re-anchor `effectiveStepStart` to that post-resume
     * boundary so the human wait and any prior-process `pid` are excluded from
     * `timeToFirstOutputMs` and `responseTimeMs`.
     */
    if (
      firstOutput == null &&
      suspendedBeforeFirstOutput &&
      timestamp != null &&
      (isToolOutcomePart(part) || part.type === 'tool-approval-response')
    ) {
      effectiveStepStart = { timestamp, pid };
    }

    if (isToolOutcomePart(part)) {
      if (firstOutput != null) {
        seenPostModelToolOutcome = true;
      }
    } else if (
      !seenPostModelToolOutcome &&
      timestamp != null &&
      isModelResponsePart(part)
    ) {
      lastModelPartBeforeToolOutcome = { timestamp, pid };
    }

    if (timestamp != null && isTranslatedOutputChunk(part)) {
      const anchor: TimestampedAnchor = { timestamp, pid };
      if (firstOutput == null) {
        firstOutput = anchor;
      } else if (previousOutput != null) {
        const gap = samePidDelta({ start: previousOutput, end: anchor });
        if (gap != null) {
          outputChunkGapsMs.push(gap);
        }
      }
      previousOutput = anchor;
    }

    if (part.type === 'tool-call' && timestamp != null) {
      toolCallAnchors.set(part.toolCallId, {
        anchor: { timestamp, pid },
        suspendedSinceCall: false,
      });
    } else if (
      (part.type === 'tool-result' && !part.preliminary) ||
      part.type === 'tool-error'
    ) {
      /*
       * Client tools have no `execute` function and are resolved by external
       * caller submissions (`client-tool-result:*`). Omit them from
       * `toolExecutionMs` to match AI SDK Core's `streamText` / `ToolLoopAgent`.
       */
      if (record.key?.startsWith('client-tool-result:')) {
        continue;
      }
      if (record.toolExecutionMs != null) {
        toolExecutionMs[part.toolCallId] = Math.max(0, record.toolExecutionMs);
      } else if (timestamp != null) {
        const callEntry = toolCallAnchors.get(part.toolCallId);
        if (callEntry != null && !callEntry.suspendedSinceCall) {
          const fallbackMs = samePidDelta({
            start: callEntry.anchor,
            end: { timestamp, pid },
          });
          if (fallbackMs != null) {
            toolExecutionMs[part.toolCallId] = fallbackMs;
          }
        }
      }
    }
  }

  const responseEnd = seenPostModelToolOutcome
    ? (lastModelPartBeforeToolOutcome ?? stepEnd)
    : stepEnd;

  const timeToFirstOutputMs = samePidDelta({
    start: effectiveStepStart,
    end: firstOutput,
  });
  const responseTimeMs =
    samePidDelta({
      start: effectiveStepStart,
      end: responseEnd,
    }) ?? 0;
  const outputDurationMs = samePidDelta({
    start: firstOutput,
    end: responseEnd,
  });

  const timeBetweenOutputChunksMs =
    outputChunkGapsMs.length > 0
      ? calculateOutputChunkTimingStats(outputChunkGapsMs)
      : undefined;

  const effectiveOutputTokensPerSecond = calculateTokensPerSecond({
    tokens: usage.outputTokens,
    durationMs: responseTimeMs,
  });
  const effectiveTotalTokensPerSecond = calculateTokensPerSecond({
    tokens: sumTokenCounts({
      tokenCount1: usage.inputTokens,
      tokenCount2: usage.outputTokens,
    }),
    durationMs: responseTimeMs,
  });
  const outputTokensPerSecond =
    outputDurationMs == null
      ? undefined
      : calculateTokensPerSecond({
          tokens: usage.outputTokens,
          durationMs: outputDurationMs,
        });
  const inputTokensPerSecond =
    timeToFirstOutputMs == null
      ? undefined
      : calculateTokensPerSecond({
          tokens: usage.inputTokens,
          durationMs: timeToFirstOutputMs,
        });

  /*
   * Compute `stepTimeMs` by summing intra-`pid` active segments split at
   * suspension markers (`session-idle`, `yield`) and `pid` transitions.
   * Each segment's duration is strictly within one process clock, so summing
   * segments excludes approval/client-tool/yield pauses with zero clock skew.
   */
  let stepTimeMs = 0;
  let segmentPid: string | undefined;
  let segmentStartTimestamp: number | undefined;
  let segmentEndTimestamp: number | undefined;
  let segmentMaxToolExecutionMs = 0;

  const flushSegment = () => {
    if (segmentStartTimestamp != null && segmentEndTimestamp != null) {
      const span = Math.max(0, segmentEndTimestamp - segmentStartTimestamp);
      stepTimeMs += Math.max(span, segmentMaxToolExecutionMs);
    } else if (segmentMaxToolExecutionMs > 0) {
      stepTimeMs += segmentMaxToolExecutionMs;
    }
    segmentPid = undefined;
    segmentStartTimestamp = undefined;
    segmentEndTimestamp = undefined;
    segmentMaxToolExecutionMs = 0;
  };

  const pushAnchor = (options: {
    anchor?: TimestampedAnchor;
    toolExecMs?: number;
  }) => {
    const { anchor, toolExecMs } = options;
    if (anchor == null || anchor.pid == null) {
      if (toolExecMs != null && toolExecMs > segmentMaxToolExecutionMs) {
        segmentMaxToolExecutionMs = toolExecMs;
      }
      return;
    }
    if (segmentPid != null && segmentPid !== anchor.pid) {
      flushSegment();
    }
    if (segmentPid == null) {
      segmentPid = anchor.pid;
      segmentStartTimestamp = anchor.timestamp;
      segmentEndTimestamp = anchor.timestamp;
    } else {
      segmentEndTimestamp = anchor.timestamp;
    }
    if (toolExecMs != null && toolExecMs > segmentMaxToolExecutionMs) {
      segmentMaxToolExecutionMs = toolExecMs;
    }
  };

  pushAnchor({ anchor: stepStart });
  for (const record of records) {
    if (record.suspension != null) {
      flushSegment();
      continue;
    }
    const anchor =
      record.timestamp != null
        ? { timestamp: record.timestamp, pid: record.pid }
        : undefined;
    const isClientTool = record.key?.startsWith('client-tool-result:') === true;
    pushAnchor({
      anchor,
      toolExecMs: isClientTool ? undefined : record.toolExecutionMs,
    });
  }
  pushAnchor({ anchor: stepEnd });
  flushSegment();

  const performance: StepResultPerformance = {
    effectiveOutputTokensPerSecond,
    outputTokensPerSecond,
    inputTokensPerSecond,
    effectiveTotalTokensPerSecond,
    stepTimeMs,
    responseTimeMs,
    toolExecutionMs,
    timeToFirstOutputMs,
    timeBetweenOutputChunksMs,
  };

  return {
    performance,
    stepStartTimestamp: effectiveStepStart?.timestamp,
    responseEndTimestamp: responseEnd?.timestamp,
    toolExecutionMsByCallId: toolExecutionMs,
  };
}

/**
 * Translates raw surviving `HarnessAgentStreamPartRecord`s of one step into
 * `StepPerformanceRecord`s and computes `StepResultPerformance`.
 */
async function computePerformanceFromRawStepRecords(options: {
  readonly stepStart?: TimestampedAnchor;
  readonly stepEnd: TimestampedAnchor;
  readonly rawRecords: ReadonlyArray<HarnessAgentStreamPartRecord>;
  readonly usage: HarnessV2Usage;
  readonly tools: ToolSet;
  readonly builtinTools?: HarnessV2BuiltinToolSet;
}): Promise<StepResultPerformance> {
  const { stepStart, stepEnd, rawRecords, usage, tools, builtinTools } =
    options;
  const records: StepPerformanceRecord[] = [];
  for (const record of rawRecords) {
    const { part } = record;
    if (part.type === 'yield' || part.type === 'session-idle') {
      records.push({
        suspension: part.type,
        timestamp: record.timestamp,
        pid: record.pid,
      });
      continue;
    }
    const toolExecutionMs = extractToolExecutionMs(part);
    const translated = await translateStreamPart({
      part,
      tools,
      builtinTools,
    });
    for (const translatedPart of translated) {
      if (translatedPart.type !== 'error' && translatedPart.type !== 'raw') {
        records.push({
          part: translatedPart,
          timestamp: record.timestamp,
          pid: record.pid,
          key: record.key,
          toolExecutionMs,
        });
      }
    }
  }
  return computeStepPerformance({
    stepStart,
    stepEnd,
    records,
    usage: asLanguageModelUsage(usage),
  }).performance;
}

/**
 * Reads all persisted stream records for a session from the World stream.
 */
async function readAllSessionStreamRecords(options: {
  readonly world: World;
  readonly session: HarnessAgentSession;
  readonly encryption: HarnessAgentStorageEncryption;
}): Promise<HarnessAgentStreamPartRecord[]> {
  const { world, session, encryption } = options;
  const decoder = new TextDecoder();
  let text = '';
  let cursor: string | undefined;
  for (;;) {
    const page = await world.streams.getChunks(
      session.runId,
      session.getStreamName(),
      { limit: 1000, cursor },
    );
    for (const chunk of page.data) {
      text += decoder.decode(chunk.data, { stream: true });
    }
    if (!page.hasMore || page.cursor == null) {
      break;
    }
    cursor = page.cursor;
  }
  text += decoder.decode();
  return decodeStreamRecords({ encryption, text });
}

/**
 * Drive-side tracker that observes stream records synchronously with zero hot-
 * path translation overhead and computes `StepResultPerformance` at each
 * `finish-step` (reconstructing prior records from the World stream only when
 * a drive resumed an open step mid-turn).
 */
export function createDriveStepPerformanceTracker(options: {
  readonly world: World;
  readonly session: HarnessAgentSession;
  readonly encryption: HarnessAgentStorageEncryption;
  readonly tools: ToolSet;
  readonly builtinTools?: HarnessV2BuiltinToolSet;
}): {
  observe(entry: {
    readonly part: HarnessAgentStreamPart;
    readonly startId?: string;
    readonly key?: string;
    readonly timestamp?: number;
    readonly pid?: string;
  }): void;
  resolveStepPerformance(options: {
    readonly turnId: string;
    readonly stepNumber: number;
    readonly usage: HarnessV2Usage;
    readonly stepEndTimestamp: number;
    readonly stepEndPid: string;
    readonly flushStream: () => Promise<void>;
  }): Promise<StepResultPerformance>;
} {
  const { world, session, encryption, tools, builtinTools } = options;
  let stepStart: TimestampedAnchor | undefined;
  let rawRecords: HarnessAgentStreamPartRecord[] = [];
  const retracted = new Set<string>();

  return {
    observe(entry) {
      const { part, startId, key, timestamp, pid } = entry;
      if (part.type === 'retract') {
        for (const id of part.startIds) {
          retracted.add(id);
        }
        rawRecords = rawRecords.filter(
          record => record.startId == null || !retracted.has(record.startId),
        );
        return;
      }
      if (startId != null && retracted.has(startId)) return;

      switch (part.type) {
        case 'start-turn':
          stepStart = timestamp != null ? { timestamp, pid } : undefined;
          rawRecords = [];
          return;

        case 'reset-step':
          if (timestamp != null) {
            stepStart = { timestamp, pid };
          }
          rawRecords = [];
          return;

        case 'finish-step':
          stepStart = timestamp != null ? { timestamp, pid } : undefined;
          rawRecords = [];
          return;

        case 'stream-start':
        case 'prompt-message':
        case 'steering-message':
        case 'finish-turn':
          return;
      }

      const record: HarnessAgentStreamPartRecord = { part };
      if (startId != null) record.startId = startId;
      if (key != null) record.key = key;
      if (timestamp != null) record.timestamp = timestamp;
      if (pid != null) record.pid = pid;
      rawRecords.push(record);
    },

    async resolveStepPerformance({
      turnId,
      stepNumber,
      usage,
      stepEndTimestamp,
      stepEndPid,
      flushStream,
    }) {
      const stepEnd: TimestampedAnchor = {
        timestamp: stepEndTimestamp,
        pid: stepEndPid,
      };
      if (stepStart != null) {
        return computePerformanceFromRawStepRecords({
          stepStart,
          stepEnd,
          rawRecords,
          usage,
          tools,
          builtinTools,
        });
      }

      /*
       * This drive resumed an open step after a suspension or yield, so its
       * `stepStart` and earlier chunks were emitted by a prior drive. Read the
       * persisted turn records once from the World stream to reconstruct the
       * full step's surviving records across drives.
       */
      await flushStream();
      const allRecords = await readAllSessionStreamRecords({
        world,
        session,
        encryption,
      });
      const turnStartKey = `turn-start:${turnId}`;
      const prevFinishKey =
        stepNumber > 0 ? `finish-step:${turnId}:${stepNumber - 1}` : undefined;
      const anchorKey = prevFinishKey ?? turnStartKey;
      const anchorIndex = allRecords.findIndex(
        record => record.key === anchorKey,
      );
      if (anchorIndex === -1) {
        return computePerformanceFromRawStepRecords({
          stepStart: undefined,
          stepEnd,
          rawRecords,
          usage,
          tools,
          builtinTools,
        });
      }

      const slice = allRecords.slice(anchorIndex);
      const sliceRetracted = new Set<string>();
      for (const record of slice) {
        if (record.part.type === 'retract') {
          for (const id of record.part.startIds) {
            sliceRetracted.add(id);
          }
        }
      }

      const anchorRecord = slice[0];
      let reconstructedStart: TimestampedAnchor | undefined =
        anchorRecord.timestamp != null
          ? { timestamp: anchorRecord.timestamp, pid: anchorRecord.pid }
          : undefined;
      let reconstructedRecords: HarnessAgentStreamPartRecord[] = [];
      for (let i = 1; i < slice.length; i++) {
        const record = slice[i];
        if (record.startId != null && sliceRetracted.has(record.startId)) {
          continue;
        }
        if (record.part.type === 'reset-step') {
          if (record.timestamp != null) {
            reconstructedStart = {
              timestamp: record.timestamp,
              pid: record.pid,
            };
          }
          reconstructedRecords = [];
          continue;
        }
        if (
          record.part.type === 'retract' ||
          record.part.type === 'stream-start' ||
          record.part.type === 'prompt-message' ||
          record.part.type === 'steering-message' ||
          record.part.type === 'finish-step' ||
          record.part.type === 'finish-turn'
        ) {
          continue;
        }
        reconstructedRecords.push(record);
      }

      return computePerformanceFromRawStepRecords({
        stepStart: reconstructedStart,
        stepEnd,
        rawRecords: reconstructedRecords,
        usage,
        tools,
        builtinTools,
      });
    },
  };
}
