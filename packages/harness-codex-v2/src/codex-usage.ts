import type { HarnessV2Usage } from '@ai-sdk/harness';
import { z } from 'zod/v4';

/**
 * Token usage of one Codex model call, as the app-server reports it in
 * `thread/tokenUsage/updated`. Input tokens include cached tokens and output
 * tokens include reasoning tokens.
 */
export const codexTokenUsageSchema = z.object({
  totalTokens: z.number(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  cacheWriteInputTokens: z.number().optional(),
  outputTokens: z.number(),
  reasoningOutputTokens: z.number(),
});

/**
 * Token usage of one Codex model call.
 */
export type CodexTokenUsage = z.infer<typeof codexTokenUsageSchema>;

/**
 * Converts the usage of a Codex model call to harness usage.
 */
export function toHarnessUsage(usage: CodexTokenUsage): HarnessV2Usage {
  const cacheWrite = usage.cacheWriteInputTokens ?? 0;
  return {
    inputTokens: {
      total: usage.inputTokens,
      noCache: Math.max(
        0,
        usage.inputTokens - usage.cachedInputTokens - cacheWrite,
      ),
      cacheRead: usage.cachedInputTokens,
      cacheWrite,
    },
    outputTokens: {
      total: usage.outputTokens,
      text: Math.max(0, usage.outputTokens - usage.reasoningOutputTokens),
      reasoning: usage.reasoningOutputTokens,
    },
    raw: { ...usage },
  };
}

/**
 * Usage of a step or turn without any reported tokens.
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
 * Adds two counts, keeping `undefined` when neither is known.
 */
function addCounts(options: { a?: number; b?: number }): number | undefined {
  const { a, b } = options;
  return a == null && b == null ? undefined : (a ?? 0) + (b ?? 0);
}

/**
 * Adds the usage of a step to a total.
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
