import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';

/**
 * OpenCode token usage shape emitted on `session.step.ended` events.
 */
export type OpenCodeTokenUsage = {
  /**
   * Input (non-cached) tokens.
   */
  readonly input?: number;

  /**
   * Output text tokens.
   */
  readonly output?: number;

  /**
   * Output reasoning tokens.
   */
  readonly reasoning?: number;

  /**
   * Cache read/write token counts.
   */
  readonly cache?: {
    /**
     * Tokens read from prompt cache.
     */
    readonly read?: number;

    /**
     * Tokens written to prompt cache.
     */
    readonly write?: number;
  };
};

/**
 * Returns a `HarnessV2Usage` with all token counts unset.
 */
export function createUnknownHarnessUsage(): HarnessV2Usage {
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
 * Sums two optional token counts, preserving `undefined` when both are unset.
 */
function sumOptional(options: {
  /**
   * Left operand.
   */
  a?: number;

  /**
   * Right operand.
   */
  b?: number;
}): number | undefined {
  if (options.a === undefined) return options.b;
  if (options.b === undefined) return options.a;
  return options.a + options.b;
}

/**
 * Accumulates two `HarnessV2Usage` objects.
 */
export function addHarnessUsage(options: {
  /**
   * Accumulated total so far.
   */
  total: HarnessV2Usage;

  /**
   * Usage from the next step.
   */
  step: HarnessV2Usage;
}): HarnessV2Usage {
  const { total, step } = options;
  return {
    inputTokens: {
      total: sumOptional({
        a: total.inputTokens.total,
        b: step.inputTokens.total,
      }),
      noCache: sumOptional({
        a: total.inputTokens.noCache,
        b: step.inputTokens.noCache,
      }),
      cacheRead: sumOptional({
        a: total.inputTokens.cacheRead,
        b: step.inputTokens.cacheRead,
      }),
      cacheWrite: sumOptional({
        a: total.inputTokens.cacheWrite,
        b: step.inputTokens.cacheWrite,
      }),
    },
    outputTokens: {
      total: sumOptional({
        a: total.outputTokens.total,
        b: step.outputTokens.total,
      }),
      text: sumOptional({
        a: total.outputTokens.text,
        b: step.outputTokens.text,
      }),
      reasoning: sumOptional({
        a: total.outputTokens.reasoning,
        b: step.outputTokens.reasoning,
      }),
    },
  };
}

/**
 * Converts OpenCode `TokenUsage.Info` into `HarnessV2Usage`.
 */
export function toHarnessUsage(options: {
  /**
   * OpenCode token usage from a step event.
   */
  tokens?: OpenCodeTokenUsage;
}): HarnessV2Usage {
  const { tokens } = options;
  if (tokens == null) {
    return createUnknownHarnessUsage();
  }
  const noCache = typeof tokens.input === 'number' ? tokens.input : undefined;
  const cacheRead =
    typeof tokens.cache?.read === 'number' ? tokens.cache.read : undefined;
  const cacheWrite =
    typeof tokens.cache?.write === 'number' ? tokens.cache.write : undefined;
  const inputTotal = sumOptional({
    a: sumOptional({ a: noCache, b: cacheRead }),
    b: cacheWrite,
  });

  const text = typeof tokens.output === 'number' ? tokens.output : undefined;
  const reasoning =
    typeof tokens.reasoning === 'number' ? tokens.reasoning : undefined;
  const outputTotal = sumOptional({ a: text, b: reasoning });

  return {
    inputTokens: {
      total: inputTotal,
      noCache,
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: outputTotal,
      text,
      reasoning,
    },
  };
}

/**
 * Maps an OpenCode finish reason string to a `HarnessV2FinishReason`.
 */
export function toHarnessFinishReason(options: {
  /**
   * OpenCode normalized finish reason (e.g. `'stop'`, `'tool-calls'`, `'length'`).
   */
  finish?: string;

  /**
   * Optional raw provider finish reason.
   */
  rawFinish?: string;
}): HarnessV2FinishReason {
  const raw = options.rawFinish ?? options.finish;
  switch (options.finish) {
    case 'stop':
    case 'end_turn':
      return { unified: 'stop', raw };
    case 'tool-calls':
    case 'tool_calls':
    case 'tool_use':
      return { unified: 'tool-calls', raw };
    case 'length':
    case 'max_tokens':
      return { unified: 'length', raw };
    case 'content-filter':
    case 'content_filter':
      return { unified: 'content-filter', raw };
    case 'error':
      return { unified: 'error', raw };
    case 'cancelled':
    case 'canceled':
    case 'aborted':
      return { unified: 'cancelled', raw };
    case 'interrupted':
      return { unified: 'interrupted', raw };
    default:
      return { unified: 'other', raw };
  }
}
