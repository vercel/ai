import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';
import type { JSONObject } from '@ai-sdk/provider';

/**
 * Token usage of one Anthropic Messages API response, as Claude Code reports
 * it. Counts are numbers, or `null` when unknown.
 */
export type ClaudeCodeMessageUsage = Readonly<Record<string, unknown>>;

/**
 * Reads a token count of a usage, if it is a number.
 */
function readCount(options: {
  usage: ClaudeCodeMessageUsage;
  name: string;
}): number | undefined {
  const value = options.usage[options.name];
  return typeof value === 'number' ? value : undefined;
}

/**
 * Converts the usage of one model response into harness usage. The input
 * total includes cached tokens; `noCache` is the uncached part.
 */
export function toHarnessUsage(usage: ClaudeCodeMessageUsage): HarnessV2Usage {
  const input = readCount({ usage, name: 'input_tokens' });
  const cacheRead = readCount({ usage, name: 'cache_read_input_tokens' });
  const cacheWrite = readCount({ usage, name: 'cache_creation_input_tokens' });
  const output = readCount({ usage, name: 'output_tokens' });
  return {
    inputTokens: {
      total:
        input == null
          ? undefined
          : input + (cacheRead ?? 0) + (cacheWrite ?? 0),
      noCache: input,
      cacheRead,
      cacheWrite,
    },
    outputTokens: { total: output, text: undefined, reasoning: undefined },
    raw: JSON.parse(JSON.stringify(usage)) as JSONObject,
  };
}

/**
 * Returns empty usage, for steps or turns without a model response.
 */
export function emptyHarnessUsage(): HarnessV2Usage {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: undefined, text: undefined, reasoning: undefined },
  };
}

/**
 * Adds two token counts. The sum is unknown only if both are unknown.
 */
function addCounts(options: { a?: number; b?: number }): number | undefined {
  const { a, b } = options;
  return a == null && b == null ? undefined : (a ?? 0) + (b ?? 0);
}

/**
 * Adds a step's usage to a running total.
 */
export function addHarnessUsage(options: {
  total: HarnessV2Usage;
  usage: HarnessV2Usage;
}): HarnessV2Usage {
  const { total, usage } = options;
  return {
    inputTokens: {
      total: addCounts({
        a: total.inputTokens.total,
        b: usage.inputTokens.total,
      }),
      noCache: addCounts({
        a: total.inputTokens.noCache,
        b: usage.inputTokens.noCache,
      }),
      cacheRead: addCounts({
        a: total.inputTokens.cacheRead,
        b: usage.inputTokens.cacheRead,
      }),
      cacheWrite: addCounts({
        a: total.inputTokens.cacheWrite,
        b: usage.inputTokens.cacheWrite,
      }),
    },
    outputTokens: {
      total: addCounts({
        a: total.outputTokens.total,
        b: usage.outputTokens.total,
      }),
      text: addCounts({
        a: total.outputTokens.text,
        b: usage.outputTokens.text,
      }),
      reasoning: addCounts({
        a: total.outputTokens.reasoning,
        b: usage.outputTokens.reasoning,
      }),
    },
  };
}

/**
 * Converts the stop reason of one model response into a finish reason.
 */
export function toHarnessFinishReason(
  stopReason: string | null | undefined,
): HarnessV2FinishReason {
  const raw = stopReason ?? undefined;
  switch (stopReason) {
    case 'end_turn':
    case 'stop_sequence':
      return { unified: 'stop', raw };
    case 'tool_use':
      return { unified: 'tool-calls', raw };
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return { unified: 'length', raw };
    case 'refusal':
      return { unified: 'content-filter', raw };
    default:
      return { unified: 'other', raw };
  }
}
