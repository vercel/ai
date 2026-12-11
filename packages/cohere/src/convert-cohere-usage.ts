import type { LanguageModelV3Usage } from '@ai-sdk/provider';

export type CohereUsageTokens = {
  input_tokens?: number | null;
  output_tokens?: number | null;
};

export type CohereUsage = {
  billed_units?:
    | (CohereUsageTokens & {
        search_units?: number | null;
        classifications?: number | null;
      })
    | null;
  tokens?: (CohereUsageTokens & { reasoning_tokens?: number | null }) | null;
  cached_tokens?: number | null;
};

export function convertCohereUsage(
  usage: CohereUsage | undefined | null,
): LanguageModelV3Usage {
  if (usage == null) {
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
      raw: undefined,
    };
  }

  // `tokens` is the only measure that matches the unified token counts.
  // `billed_units` count billed units rather than tokens, so they are never
  // used as token counts or reduced by cached tokens. They are returned in
  // `providerMetadata.cohere.billedUnits` instead.
  const inputTokens = usage.tokens?.input_tokens ?? undefined;
  const outputTokens = usage.tokens?.output_tokens ?? undefined;
  // Only reported when the model reasoned. Included in `output_tokens`.
  const reasoningTokens = usage.tokens?.reasoning_tokens ?? undefined;
  const cacheReadTokens = usage.cached_tokens ?? undefined;

  return {
    inputTokens: {
      total: inputTokens,
      noCache:
        inputTokens != null && cacheReadTokens != null
          ? inputTokens - cacheReadTokens
          : inputTokens,
      cacheRead: cacheReadTokens,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: outputTokens,
      text:
        outputTokens != null && reasoningTokens != null
          ? Math.max(0, outputTokens - reasoningTokens)
          : outputTokens,
      reasoning: reasoningTokens,
    },
    raw: usage,
  };
}
