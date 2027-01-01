import type { Annotation, LogProb, MessagePhase } from './open-responses-api';

export type OpenResponsesProviderMetadata = {
  responseId: string | null | undefined;
  serviceTier?: string;
  logprobs?: Array<Array<LogProb>>;
};

export type OpenResponsesTextProviderMetadata = {
  itemId: string;
  phase?: MessagePhase | null;
  annotations?: Array<Annotation>;
};

export type OpenResponsesReasoningProviderMetadata = {
  itemId: string;
  reasoningSummary: Array<{ type: 'summary_text'; text: string }>;
  reasoningContent: Array<{ type: 'reasoning_text'; text: string }> | null;
  reasoningEncryptedContent?: string;
};

export type OpenResponsesToolCallProviderMetadata = {
  itemId: string;
};
