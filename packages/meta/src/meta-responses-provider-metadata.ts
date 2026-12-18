import type {
  OpenResponsesProviderMetadata,
  OpenResponsesReasoningProviderMetadata,
  OpenResponsesTextProviderMetadata,
} from '@ai-sdk/open-responses';

export type MetaResponsesProviderMetadata = {
  meta: OpenResponsesProviderMetadata;
};

export type MetaResponsesReasoningProviderMetadata = {
  meta: OpenResponsesReasoningProviderMetadata;
};

export type MetaResponsesTextProviderMetadata = {
  meta: OpenResponsesTextProviderMetadata;
};

/**
 * @deprecated Meta does not emit document source provider metadata.
 */
export type MetaResponsesSourceDocumentProviderMetadata = {
  meta: Record<string, never>;
};
