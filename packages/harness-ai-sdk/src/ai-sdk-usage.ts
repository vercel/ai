import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';
import type { FinishReason, LanguageModelUsage } from 'ai';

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
