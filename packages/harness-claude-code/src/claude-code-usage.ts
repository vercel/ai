import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';
import { toJSONObject } from './to-json-value';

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
    raw: toJSONObject({ value: usage }),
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
