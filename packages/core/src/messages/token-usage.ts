import type { LanguageModelUsage } from '../types/usage';

/**
 * Actual provider-reported token consumption for a single model request.
 */
export interface TokenUsageRecord {
  /** Provider-reported input tokens for this request. */
  inputTokens: number;
  /** Provider-reported output tokens for this request. */
  outputTokens: number;
  /** Provider-reported total tokens (`inputTokens + outputTokens`). */
  totalTokens: number;
  /** Cached input tokens read, when reported by the provider. */
  cachedInputTokens?: number;
  /** Cache write input tokens, when reported by the provider. */
  cacheWriteTokens?: number;
  /** Reasoning output tokens, when reported by the provider. */
  reasoningTokens?: number;
  /** Step number when recorded from `onStepEnd`, or caller-supplied step index. */
  stepNumber?: number;
  /** Optional caller-supplied label (e.g. `'compaction'` or `'step'`). */
  label?: string;
}

/**
 * Cumulative provider-reported token consumption across all recorded requests.
 */
export interface TokenUsageTotals {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens: number;
  readonly reasoningTokens: number;
}

/**
 * Serializable snapshot of recorded token usage for persisting across turns or
 * durable workflows.
 */
export interface TokenUsageSnapshot {
  records: TokenUsageRecord[];
}

/**
 * Options for `tokenUsage()`.
 */
export interface TokenUsageOptions {
  /**
   * Optional snapshot previously produced by `toJSON()` to resume aggregating
   * usage across requests or durable sessions.
   */
  snapshot?: TokenUsageSnapshot;
}

/**
 * Optional metadata attached to a recorded usage entry.
 */
export interface TokenUsageRecordMeta {
  stepNumber?: number;
  label?: string;
}

/**
 * Composable aggregator for actual provider-reported token usage across model
 * requests and agent steps.
 */
export interface TokenUsage {
  /**
   * Records actual provider-reported usage from a completed model response.
   */
  record(
    usage: LanguageModelUsage,
    meta?: TokenUsageRecordMeta,
  ): TokenUsageRecord;

  /**
   * Bound callback assignable directly to `onStepEnd` on `generateText`,
   * `streamText`, or `ToolLoopAgent`.
   */
  onStepEnd: (event: {
    readonly usage: LanguageModelUsage;
    readonly stepNumber?: number;
  }) => void;

  /**
   * Most recently recorded request's usage, or `undefined` before the first
   * response. Useful for checking the latest context size (`usage.last?.inputTokens`).
   */
  readonly last: TokenUsageRecord | undefined;

  /**
   * All recorded per-request usage entries, in chronological order.
   */
  readonly records: readonly TokenUsageRecord[];

  /**
   * Cumulative tokens consumed across all recorded requests.
   */
  readonly totals: TokenUsageTotals;

  /**
   * Clears all recorded usage entries.
   */
  reset(): void;

  /**
   * Returns a JSON-serializable snapshot of all recorded usage entries.
   */
  toJSON(): TokenUsageSnapshot;
}

/**
 * Creates a composable token usage aggregator that stores actual
 * provider-reported input and output token consumption for each request and
 * exposes per-request `records`, the latest request (`last`), and cumulative
 * `totals`.
 */
export function tokenUsage(options: TokenUsageOptions = {}): TokenUsage {
  const records: TokenUsageRecord[] = options.snapshot
    ? options.snapshot.records.map(r => ({ ...r }))
    : [];

  const record = (
    usage: LanguageModelUsage,
    meta?: TokenUsageRecordMeta,
  ): TokenUsageRecord => {
    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    const totalTokens = usage.totalTokens ?? inputTokens + outputTokens;
    const cachedInputTokens = usage.inputTokenDetails?.cacheReadTokens;
    const cacheWriteTokens = usage.inputTokenDetails?.cacheWriteTokens;
    const reasoningTokens = usage.outputTokenDetails?.reasoningTokens;

    const entry: TokenUsageRecord = {
      inputTokens,
      outputTokens,
      totalTokens,
      ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
      ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
      ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
      ...(meta?.stepNumber !== undefined
        ? { stepNumber: meta.stepNumber }
        : {}),
      ...(meta?.label !== undefined ? { label: meta.label } : {}),
    };

    records.push(entry);
    return entry;
  };

  const onStepEnd = (event: {
    readonly usage: LanguageModelUsage;
    readonly stepNumber?: number;
  }): void => {
    record(
      event.usage,
      event.stepNumber !== undefined
        ? { stepNumber: event.stepNumber }
        : undefined,
    );
  };

  const reset = (): void => {
    records.length = 0;
  };

  const toJSON = (): TokenUsageSnapshot => ({
    records: records.map(r => ({ ...r })),
  });

  return {
    record,
    onStepEnd,
    get last(): TokenUsageRecord | undefined {
      return records.at(-1);
    },
    get records(): readonly TokenUsageRecord[] {
      return records;
    },
    get totals(): TokenUsageTotals {
      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;
      let cachedInputTokens = 0;
      let cacheWriteTokens = 0;
      let reasoningTokens = 0;

      for (const r of records) {
        inputTokens += r.inputTokens;
        outputTokens += r.outputTokens;
        totalTokens += r.totalTokens;
        cachedInputTokens += r.cachedInputTokens ?? 0;
        cacheWriteTokens += r.cacheWriteTokens ?? 0;
        reasoningTokens += r.reasoningTokens ?? 0;
      }

      return {
        inputTokens,
        outputTokens,
        totalTokens,
        cachedInputTokens,
        cacheWriteTokens,
        reasoningTokens,
      };
    },
    reset,
    toJSON,
  };
}
