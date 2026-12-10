import type { JSONValue } from '@ai-sdk/provider';
import type { AnthropicUsageIteration } from './anthropic-message-metadata';
import type { AnthropicUsageIteration as WireUsageIteration } from './convert-anthropic-messages-usage';

export function mapAnthropicUsageIteration(
  iteration: WireUsageIteration,
): AnthropicUsageIteration {
  const cacheCreation = mapCacheCreation(iteration.cache_creation);

  return {
    type: iteration.type,
    ...(iteration.model != null ? { model: iteration.model } : {}),
    inputTokens: iteration.input_tokens,
    outputTokens: iteration.output_tokens,
    ...(iteration.cache_creation_input_tokens
      ? { cacheCreationInputTokens: iteration.cache_creation_input_tokens }
      : {}),
    ...(iteration.cache_read_input_tokens
      ? { cacheReadInputTokens: iteration.cache_read_input_tokens }
      : {}),
    ...(cacheCreation !== undefined ? { cacheCreation } : {}),
  };
}

function mapCacheCreation(
  value: JSONValue | undefined,
): AnthropicUsageIteration['cacheCreation'] {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const {
    ephemeral_5m_input_tokens: tokens5m,
    ephemeral_1h_input_tokens: tokens1h,
  } = value;
  if (!isOptionalTokenCount(tokens5m) || !isOptionalTokenCount(tokens1h)) {
    return undefined;
  }
  if ((tokens5m ?? 0) === 0 && (tokens1h ?? 0) === 0) return undefined;

  return {
    ...(tokens5m != null ? { ephemeral5mInputTokens: tokens5m } : {}),
    ...(tokens1h != null ? { ephemeral1hInputTokens: tokens1h } : {}),
  };
}

function isOptionalTokenCount(
  value: unknown,
): value is number | null | undefined {
  return (
    value == null ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  );
}
