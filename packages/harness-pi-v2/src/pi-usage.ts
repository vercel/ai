import type { HarnessV2FinishReason, HarnessV2Usage } from '@ai-sdk/harness';
import type { AssistantMessage, Usage } from '@earendil-works/pi-ai';
import { toJSONObject } from './to-json-value';

/**
 * Converts Pi's token usage of one model response into harness usage. Pi's
 * `input` excludes cached tokens, so the input total adds the cache reads and
 * writes. The raw Pi usage is kept under `raw`.
 */
export function toHarnessUsage(options: {
  /**
   * Pi usage of one model response.
   */
  usage: Usage;
}): HarnessV2Usage {
  const { usage } = options;
  return {
    inputTokens: {
      total: usage.input + usage.cacheRead + usage.cacheWrite,
      noCache: usage.input,
      cacheRead: usage.cacheRead,
      cacheWrite: usage.cacheWrite,
    },
    outputTokens: {
      total: usage.output,
      text:
        usage.reasoning === undefined
          ? undefined
          : usage.output - usage.reasoning,
      reasoning: usage.reasoning,
    },
    raw: toJSONObject({ value: usage }),
  };
}

/**
 * Maps the stop reason of a Pi model response to a harness finish reason,
 * keeping Pi's stop reason as the raw reason.
 */
export function toHarnessFinishReason(options: {
  /**
   * Pi model response.
   */
  message: AssistantMessage;
}): HarnessV2FinishReason {
  const raw = options.message.stopReason;
  switch (raw) {
    case 'stop':
      return { unified: 'stop', raw };
    case 'length':
      return { unified: 'length', raw };
    case 'toolUse':
      return { unified: 'tool-calls', raw };
    case 'error':
      return { unified: 'error', raw };
    case 'aborted':
      return { unified: 'interrupted', raw };
    default:
      return { unified: 'other', raw };
  }
}
