import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';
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
 * Maps a Codex turn completion status to a harness finish reason.
 */
export function toHarnessFinishReason(
  status: 'completed' | 'interrupted' | 'failed' | 'inProgress',
): HarnessV2FinishReason {
  return {
    unified: status === 'completed' ? 'stop' : 'error',
    raw: status,
  };
}
