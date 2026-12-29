import type { LanguageModelV4FinishReason } from '@ai-sdk/provider';

export function mapOpenResponsesFinishReason({
  finishReason,
  hasToolCalls,
  hasRefusal = false,
}: {
  finishReason: string | null | undefined;
  hasToolCalls: boolean;
  hasRefusal?: boolean;
}): LanguageModelV4FinishReason['unified'] {
  switch (finishReason) {
    case undefined:
    case null:
      if (hasRefusal) {
        return 'content-filter';
      }
      return hasToolCalls ? 'tool-calls' : 'stop';
    case 'max_output_tokens':
      return 'length';
    case 'content_filter':
      return 'content-filter';
    default:
      return hasToolCalls ? 'tool-calls' : 'other';
  }
}
