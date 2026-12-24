import type { HarnessV2Usage } from './harness-v2-stream-part';

/**
 * Returns a `HarnessV2Usage` object with all token counts `undefined`.
 */
export function createEmptyHarnessV2Usage(): HarnessV2Usage {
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
 * Sums two optional token counts, returning `undefined` only when both are
 * `undefined`.
 */
function addOptionalTokenCount(options: {
  left?: number;
  right?: number;
}): number | undefined {
  const { left, right } = options;
  if (left === undefined) return right;
  if (right === undefined) return left;
  return left + right;
}

/**
 * Merges a sequence of `HarnessV2Usage` values by summing each token counter
 * field by field. A counter stays `undefined` only when every input omits it.
 * Raw provider usage is not aggregated.
 */
export function mergeHarnessV2Usage(
  usages: ReadonlyArray<HarnessV2Usage>,
): HarnessV2Usage {
  let result = createEmptyHarnessV2Usage();
  for (const usage of usages) {
    result = {
      inputTokens: {
        total: addOptionalTokenCount({
          left: result.inputTokens.total,
          right: usage.inputTokens.total,
        }),
        noCache: addOptionalTokenCount({
          left: result.inputTokens.noCache,
          right: usage.inputTokens.noCache,
        }),
        cacheRead: addOptionalTokenCount({
          left: result.inputTokens.cacheRead,
          right: usage.inputTokens.cacheRead,
        }),
        cacheWrite: addOptionalTokenCount({
          left: result.inputTokens.cacheWrite,
          right: usage.inputTokens.cacheWrite,
        }),
      },
      outputTokens: {
        total: addOptionalTokenCount({
          left: result.outputTokens.total,
          right: usage.outputTokens.total,
        }),
        text: addOptionalTokenCount({
          left: result.outputTokens.text,
          right: usage.outputTokens.text,
        }),
        reasoning: addOptionalTokenCount({
          left: result.outputTokens.reasoning,
          right: usage.outputTokens.reasoning,
        }),
      },
    };
  }
  return result;
}
