import type { ToolSet } from '@ai-sdk/provider-utils';
import type {
  LanguageModelUsage,
  OutputChunkTimingStats,
  StepResultPerformance,
  TextStreamPart,
} from 'ai';
import { asLanguageModelUsage, calculateTokensPerSecond } from 'ai/internal';
import type { World } from '@workflow/world';
import type { HarnessV2BuiltinToolSet } from '../../../v2/harness-v2-builtin-tool';
import type { HarnessV2Usage } from '../../../v2/harness-v2-stream-part';
import type { HarnessAgentSession } from '../harness-agent-session';
import type { HarnessAgentStorageEncryption } from './create-storage-encryption';
import {
  decodeStreamRecords,
  type HarnessAgentStreamPart,
} from './create-stream-writer';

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
 * Minimal event classification used by `computeStepPerformance` so drive-side
 * tracking never retains stream payloads or fabricates `TextStreamPart`s.
 */
export type StepPerformanceEventKind =
  | 'output-chunk'
  | 'model-response-end'
  | 'tool-call'
  | 'tool-result'
  | 'tool-error'
  | 'tool-output-denied'
  | 'tool-approval-request'
  | 'tool-approval-response'
  | 'suspension';

/**
 * One surviving record of a step used to compute `StepResultPerformance`.
 */
export type StepPerformanceRecord = {
  /**
   * Pre-classified timing event kind, used when tracking raw engine parts
   * without retaining payloads.
   */
  readonly kind?: StepPerformanceEventKind;

  /**
   * Tool call ID associated with tool or approval events when `kind` is set.
   */
  readonly toolCallId?: string;

  /**
   * Translated AI SDK stream part, if this record was collected from a
   * consumer/telemetry stream.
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
 * Classifies a raw `HarnessAgentStreamPart` or translated `TextStreamPart`
 * into its minimal performance event kind and optional `toolCallId`, returning
 * `undefined` for non-timing parts (such as `raw`, `error`, `compaction`,
 * `file-change`, empty deltas, and preliminary results).
 */
function classifyStreamPart(
  part: HarnessAgentStreamPart | TextStreamPart<ToolSet>,
): { kind: StepPerformanceEventKind; toolCallId?: string } | undefined {
  switch (part.type) {
    case 'yield':
    case 'session-idle':
      return { kind: 'suspension' };
    case 'text-delta':
    case 'reasoning-delta':
      return ('delta' in part ? part.delta.length : part.text.length) > 0
        ? { kind: 'output-chunk' }
        : undefined;
    case 'tool-input-delta':
      return part.delta.length > 0 ? { kind: 'output-chunk' } : undefined;
    case 'file':
    case 'reasoning-file':
      return { kind: 'output-chunk' };
    case 'text-end':
    case 'reasoning-end':
    case 'tool-input-end':
      return { kind: 'model-response-end' };
    case 'tool-call':
      return isSyntheticHarnessToolCallId(part.toolCallId)
        ? undefined
        : { kind: 'tool-call', toolCallId: part.toolCallId };
    case 'tool-result':
      return part.preliminary || isSyntheticHarnessToolCallId(part.toolCallId)
        ? undefined
        : { kind: 'tool-result', toolCallId: part.toolCallId };
    case 'tool-error':
      return isSyntheticHarnessToolCallId(part.toolCallId)
        ? undefined
        : { kind: 'tool-error', toolCallId: part.toolCallId };
    case 'tool-output-denied':
      return { kind: 'tool-output-denied' };
    case 'tool-approval-request':
      return {
        kind: 'tool-approval-request',
        toolCallId: part.toolCall.toolCallId,
      };
    case 'tool-approval-response':
      return { kind: 'tool-approval-response' };
    default:
      return undefined;
  }
}

/**
 * Returns whether a `toolCallId` belongs to a synthetic harness lifecycle
 * event (`compaction` or `file-change`) rather than a real tool call.
 */
function isSyntheticHarnessToolCallId(toolCallId: string): boolean {
  return (
    toolCallId.startsWith('harness-compaction-') ||
    toolCallId.startsWith('harness-file-change-')
  );
}

/**
 * Returns whether a classified event kind represents a tool execution outcome.
 */
function isToolOutcomeKind(kind: StepPerformanceEventKind): boolean {
  return (
    kind === 'tool-result' ||
    kind === 'tool-error' ||
    kind === 'tool-output-denied'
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
    const classified =
      record.kind != null
        ? { kind: record.kind, toolCallId: record.toolCallId }
        : record.suspension != null
          ? { kind: 'suspension' as const }
          : record.part != null
            ? classifyStreamPart(record.part)
            : undefined;
    if (classified == null) continue;

    const { kind, toolCallId } = classified;
    const { timestamp, pid } = record;

    if (kind === 'suspension') {
      if (firstOutput == null) {
        suspendedBeforeFirstOutput = true;
        effectiveStepStart = undefined;
      }
      for (const entry of toolCallAnchors.values()) {
        entry.suspendedSinceCall = true;
      }
      continue;
    }

    if (kind === 'tool-approval-request') {
      if (toolCallId != null) {
        const entry = toolCallAnchors.get(toolCallId);
        if (entry != null) {
          entry.suspendedSinceCall = true;
        }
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
      (isToolOutcomeKind(kind) || kind === 'tool-approval-response')
    ) {
      effectiveStepStart = { timestamp, pid };
    }

    if (isToolOutcomeKind(kind)) {
      if (firstOutput != null) {
        seenPostModelToolOutcome = true;
      }
    } else if (
      !seenPostModelToolOutcome &&
      timestamp != null &&
      (kind === 'output-chunk' ||
        kind === 'tool-call' ||
        kind === 'model-response-end')
    ) {
      lastModelPartBeforeToolOutcome = { timestamp, pid };
    }

    if (
      timestamp != null &&
      (kind === 'output-chunk' || kind === 'tool-call')
    ) {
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

    if (kind === 'tool-call' && toolCallId != null && timestamp != null) {
      toolCallAnchors.set(toolCallId, {
        anchor: { timestamp, pid },
        suspendedSinceCall: false,
      });
    } else if (
      (kind === 'tool-result' || kind === 'tool-error') &&
      toolCallId != null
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
        toolExecutionMs[toolCallId] = Math.max(0, record.toolExecutionMs);
      } else if (timestamp != null) {
        const callEntry = toolCallAnchors.get(toolCallId);
        if (callEntry != null && !callEntry.suspendedSinceCall) {
          const fallbackMs = samePidDelta({
            start: callEntry.anchor,
            end: { timestamp, pid },
          });
          if (fallbackMs != null) {
            toolExecutionMs[toolCallId] = fallbackMs;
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

  const flushSegment = () => {
    if (segmentStartTimestamp != null && segmentEndTimestamp != null) {
      stepTimeMs += Math.max(0, segmentEndTimestamp - segmentStartTimestamp);
    }
    segmentPid = undefined;
    segmentStartTimestamp = undefined;
    segmentEndTimestamp = undefined;
  };

  const pushAnchor = (options: {
    anchor?: TimestampedAnchor;
    toolExecMs?: number;
  }) => {
    const { anchor, toolExecMs } = options;
    if (anchor == null || anchor.pid == null) {
      return;
    }
    if (segmentPid != null && segmentPid !== anchor.pid) {
      flushSegment();
    }
    const effectiveStart =
      toolExecMs != null && toolExecMs > 0
        ? anchor.timestamp - toolExecMs
        : anchor.timestamp;
    if (segmentPid == null) {
      segmentPid = anchor.pid;
      segmentStartTimestamp = effectiveStart;
      segmentEndTimestamp = anchor.timestamp;
    } else {
      if (
        segmentStartTimestamp == null ||
        effectiveStart < segmentStartTimestamp
      ) {
        segmentStartTimestamp = effectiveStart;
      }
      if (
        segmentEndTimestamp == null ||
        anchor.timestamp > segmentEndTimestamp
      ) {
        segmentEndTimestamp = anchor.timestamp;
      }
    }
  };

  pushAnchor({ anchor: stepStart });
  for (const record of records) {
    if (record.suspension != null || record.kind === 'suspension') {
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

const MAX_TRACKED_STEP_RECORDS = 200_000;

const DEFAULT_MAX_RECONSTRUCTION_BYTES = 16 * 1024 * 1024;

/**
 * Lightweight tracked record retained by `createDriveStepPerformanceTracker`
 * without holding onto raw payloads, text deltas, or tool inputs/outputs.
 */
type TrackedStepPerformanceRecord = StepPerformanceRecord & {
  /**
   * Effect attempt ID that produced the record, used to drop retracted entries.
   */
  readonly startId?: string;
};

/**
 * Extracts only the scalar timing metadata needed by `computeStepPerformance`
 * from a raw `HarnessAgentStreamPart`, discarding raw payloads, text content,
 * tool inputs/outputs, and metadata so producer memory stays bounded.
 */
function toLightweightPerformanceRecord(options: {
  readonly part: HarnessAgentStreamPart;
  readonly startId?: string;
  readonly key?: string;
  readonly timestamp?: number;
  readonly pid?: string;
}): TrackedStepPerformanceRecord | undefined {
  const { part, startId, key, timestamp, pid } = options;
  const classified = classifyStreamPart(part);
  if (classified == null) return undefined;
  return {
    kind: classified.kind,
    toolCallId: classified.toolCallId,
    startId,
    key,
    timestamp,
    pid,
    toolExecutionMs: extractToolExecutionMs(part),
  };
}

/**
 * Incrementally decodes persisted World stream chunks, discarding all records
 * before `anchorKey` and retaining only bounded lightweight timing metadata for
 * the open step. Stops and returns `{ exceededBudget: true }` if cumulative
 * chunk bytes exceed `maxReconstructionBytes`.
 */
async function reconstructOpenStepFromWorldStream(options: {
  readonly world: World;
  readonly session: HarnessAgentSession;
  readonly encryption: HarnessAgentStorageEncryption;
  readonly anchorKey: string;
  readonly maxReconstructionBytes: number;
}): Promise<
  | { readonly status: 'exceeded-budget' }
  | { readonly status: 'not-found' }
  | {
      readonly status: 'found';
      readonly stepStart?: TimestampedAnchor;
      readonly records: ReadonlyArray<TrackedStepPerformanceRecord>;
    }
> {
  const { world, session, encryption, anchorKey, maxReconstructionBytes } =
    options;
  const decoder = new TextDecoder();
  let cursor: string | undefined;
  let totalBytes = 0;
  let anchorFound = false;
  let reconstructedStart: TimestampedAnchor | undefined;
  let reconstructedRecords: TrackedStepPerformanceRecord[] = [];
  const sliceRetracted = new Set<string>();

  for (;;) {
    const page = await world.streams.getChunks(
      session.runId,
      session.getStreamName(),
      { limit: 1000, cursor },
    );
    for (const chunk of page.data) {
      totalBytes += chunk.data.byteLength;
      if (totalBytes > maxReconstructionBytes) {
        return { status: 'exceeded-budget' };
      }
      const decoded = await decodeStreamRecords({
        encryption,
        text: decoder.decode(chunk.data),
      });
      for (const record of decoded) {
        if (!anchorFound) {
          if (record.key === anchorKey) {
            anchorFound = true;
            reconstructedStart =
              record.timestamp != null
                ? { timestamp: record.timestamp, pid: record.pid }
                : undefined;
          }
          continue;
        }
        if (record.part.type === 'retract') {
          for (const id of record.part.startIds) {
            sliceRetracted.add(id);
          }
          reconstructedRecords = reconstructedRecords.filter(
            entry =>
              entry.startId == null || !sliceRetracted.has(entry.startId),
          );
          continue;
        }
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
        if (reconstructedRecords.length >= MAX_TRACKED_STEP_RECORDS) {
          continue;
        }
        const lightweight = toLightweightPerformanceRecord({
          part: record.part,
          startId: record.startId,
          key: record.key,
          timestamp: record.timestamp,
          pid: record.pid,
        });
        if (lightweight != null) {
          reconstructedRecords.push(lightweight);
        }
      }
    }
    if (!page.hasMore || page.cursor == null) {
      break;
    }
    cursor = page.cursor;
  }

  if (!anchorFound) {
    return { status: 'not-found' };
  }
  return {
    status: 'found',
    stepStart: reconstructedStart,
    records: reconstructedRecords,
  };
}

/**
 * Drive-side tracker that observes stream records synchronously, retaining only
 * bounded scalar timing metadata (never raw payloads, text, or tool outputs),
 * and computes `StepResultPerformance` at each `finish-step` (reconstructing
 * prior records incrementally from the World stream only when a drive resumed
 * an open step mid-turn).
 */
export function createDriveStepPerformanceTracker(options: {
  readonly world: World;
  readonly session: HarnessAgentSession;
  readonly encryption: HarnessAgentStorageEncryption;
  readonly tools: ToolSet;
  readonly builtinTools?: HarnessV2BuiltinToolSet;
  readonly maxReconstructionBytes?: number;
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
  }): Promise<StepResultPerformance | undefined>;
} {
  const {
    world,
    session,
    encryption,
    maxReconstructionBytes = DEFAULT_MAX_RECONSTRUCTION_BYTES,
  } = options;
  let stepStart: TimestampedAnchor | undefined;
  let trackedRecords: TrackedStepPerformanceRecord[] = [];
  const retracted = new Set<string>();

  return {
    observe(entry) {
      const { part, startId, key, timestamp, pid } = entry;
      if (part.type === 'retract') {
        for (const id of part.startIds) {
          retracted.add(id);
        }
        trackedRecords = trackedRecords.filter(
          record => record.startId == null || !retracted.has(record.startId),
        );
        return;
      }
      if (startId != null && retracted.has(startId)) return;

      switch (part.type) {
        case 'start-turn':
          stepStart = timestamp != null ? { timestamp, pid } : undefined;
          trackedRecords = [];
          return;

        case 'reset-step':
          if (timestamp != null) {
            stepStart = { timestamp, pid };
          }
          trackedRecords = [];
          return;

        case 'finish-step':
          stepStart = timestamp != null ? { timestamp, pid } : undefined;
          trackedRecords = [];
          return;
      }

      if (trackedRecords.length >= MAX_TRACKED_STEP_RECORDS) {
        return;
      }
      const lightweight = toLightweightPerformanceRecord({
        part,
        startId,
        key,
        timestamp,
        pid,
      });
      if (lightweight != null) {
        trackedRecords.push(lightweight);
      }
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
        return computeStepPerformance({
          stepStart,
          stepEnd,
          records: trackedRecords,
          usage: asLanguageModelUsage(usage),
        }).performance;
      }

      /*
       * This drive resumed an open step after a suspension or yield, so its
       * `stepStart` and earlier chunks were emitted by a prior drive. Scan the
       * persisted World stream incrementally under a strict byte budget so
       * long-lived sessions cannot exhaust worker memory during continuations.
       */
      await flushStream();
      const turnStartKey = `turn-start:${turnId}`;
      const prevFinishKey =
        stepNumber > 0 ? `finish-step:${turnId}:${stepNumber - 1}` : undefined;
      const anchorKey = prevFinishKey ?? turnStartKey;
      const reconstructed = await reconstructOpenStepFromWorldStream({
        world,
        session,
        encryption,
        anchorKey,
        maxReconstructionBytes,
      });
      if (reconstructed.status === 'exceeded-budget') {
        return;
      }
      if (reconstructed.status === 'not-found') {
        return computeStepPerformance({
          stepStart: undefined,
          stepEnd,
          records: trackedRecords,
          usage: asLanguageModelUsage(usage),
        }).performance;
      }

      return computeStepPerformance({
        stepStart: reconstructed.stepStart,
        stepEnd,
        records: reconstructed.records,
        usage: asLanguageModelUsage(usage),
      }).performance;
    },
  };
}
