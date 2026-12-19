import type {
  ResponsesProviderMetadata,
  ResponsesReasoningProviderMetadata,
  ResponsesSourceDocumentProviderMetadata,
  ResponsesTextProviderMetadata,
} from '@ai-sdk/openai/internal';

export type MetaResponsesProviderMetadata = {
  meta: ResponsesProviderMetadata;
};

export type MetaResponsesReasoningProviderMetadata = {
  meta: ResponsesReasoningProviderMetadata;
};

export type MetaResponsesTextProviderMetadata = {
  meta: ResponsesTextProviderMetadata;
};

export type MetaResponsesSourceDocumentProviderMetadata = {
  meta: ResponsesSourceDocumentProviderMetadata;
};
