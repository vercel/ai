import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';
import type { FinishReason, LanguageModelUsage } from 'ai';

/**
 * Returns an empty `HarnessV2Usage` accumulator with all counters undefined.
 */
export function emptyAiSdkUsage(): HarnessV2Usage {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: undefined,
      text: undefined,
      reasoning: undefined,
    },
  };
}

/**
 * Converts an AI SDK `LanguageModelUsage` object into `HarnessV2Usage`.
 */
export function toHarnessUsage(options: {
  /**
   * Token usage reported by AI SDK `streamText` / `ToolLoopAgent`.
   */
  usage: LanguageModelUsage;
}): HarnessV2Usage {
  const { usage } = options;
  const result: HarnessV2Usage = {
    inputTokens: {
      total: usage.inputTokens,
      noCache: usage.inputTokenDetails?.noCacheTokens,
      cacheRead: usage.inputTokenDetails?.cacheReadTokens,
      cacheWrite: usage.inputTokenDetails?.cacheWriteTokens,
    },
    outputTokens: {
      total: usage.outputTokens,
      text: usage.outputTokenDetails?.textTokens,
      reasoning: usage.outputTokenDetails?.reasoningTokens,
    },
  };
  if (usage.raw !== undefined) {
    result.raw = usage.raw;
  }
  return result;
}

/**
 * Sums two optional token counters, returning `undefined` when both are absent.
 */
function addOptionalNumber(options: {
  /**
   * Left operand.
   */
  left?: number;

  /**
   * Right operand.
   */
  right?: number;
}): number | undefined {
  const { left, right } = options;
  if (left === undefined && right === undefined) {
    return undefined;
  }
  return (left ?? 0) + (right ?? 0);
}

/**
 * Sums two `HarnessV2Usage` values, preserving `undefined` when both sides
 * omit a counter.
 */
export function addHarnessUsage(options: {
  /**
   * Running total usage.
   */
  total: HarnessV2Usage;

  /**
   * Step usage to add.
   */
  delta: HarnessV2Usage;
}): HarnessV2Usage {
  const { total, delta } = options;
  return {
    inputTokens: {
      total: addOptionalNumber({
        left: total.inputTokens.total,
        right: delta.inputTokens.total,
      }),
      noCache: addOptionalNumber({
        left: total.inputTokens.noCache,
        right: delta.inputTokens.noCache,
      }),
      cacheRead: addOptionalNumber({
        left: total.inputTokens.cacheRead,
        right: delta.inputTokens.cacheRead,
      }),
      cacheWrite: addOptionalNumber({
        left: total.inputTokens.cacheWrite,
        right: delta.inputTokens.cacheWrite,
      }),
    },
    outputTokens: {
      total: addOptionalNumber({
        left: total.outputTokens.total,
        right: delta.outputTokens.total,
      }),
      text: addOptionalNumber({
        left: total.outputTokens.text,
        right: delta.outputTokens.text,
      }),
      reasoning: addOptionalNumber({
        left: total.outputTokens.reasoning,
        right: delta.outputTokens.reasoning,
      }),
    },
  };
}

/**
 * Maps an AI SDK `FinishReason` and optional raw reason string to
 * `HarnessV2FinishReason`.
 */
export function toHarnessFinishReason(options: {
  /**
   * Unified finish reason from AI SDK `streamText` / `ToolLoopAgent`.
   */
  finishReason: FinishReason;

  /**
   * Optional provider-specific raw finish reason.
   */
  rawFinishReason?: string;
}): HarnessV2FinishReason {
  const { finishReason, rawFinishReason } = options;
  switch (finishReason) {
    case 'stop':
    case 'length':
    case 'content-filter':
    case 'tool-calls':
    case 'error':
      return { unified: finishReason, raw: rawFinishReason };
    default:
      return { unified: 'other', raw: rawFinishReason };
  }
}
