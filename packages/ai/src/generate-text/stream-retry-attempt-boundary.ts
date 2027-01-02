import type { LanguageModelV4, SharedV4Warning } from '@ai-sdk/provider';
import type { ModelMessage, ToolSet } from '@ai-sdk/provider-utils';

const streamRetryAttemptBoundarySymbol = Symbol('streamRetryAttemptBoundary');

export type StreamRetryAttemptBoundaryPart = {
  [streamRetryAttemptBoundarySymbol]: true;
  warnings: Array<SharedV4Warning>;
  hasExecutionTools?: boolean;
  executionTools?: ToolSet;
  messages?: Array<ModelMessage>;
  model?: LanguageModelV4;
};

export function createStreamRetryAttemptBoundaryPart({
  warnings,
  hasExecutionTools,
  executionTools,
  messages,
  model,
}: {
  warnings: Array<SharedV4Warning>;
  hasExecutionTools?: boolean;
  executionTools?: ToolSet;
  messages?: Array<ModelMessage>;
  model?: LanguageModelV4;
}): StreamRetryAttemptBoundaryPart {
  return {
    [streamRetryAttemptBoundarySymbol]: true,
    warnings,
    ...(hasExecutionTools ? { hasExecutionTools, executionTools } : {}),
    ...(messages !== undefined ? { messages } : {}),
    ...(model !== undefined ? { model } : {}),
  };
}

export function isStreamRetryAttemptBoundaryPart(
  part: unknown,
): part is StreamRetryAttemptBoundaryPart {
  return (
    typeof part === 'object' &&
    part != null &&
    streamRetryAttemptBoundarySymbol in part
  );
}
