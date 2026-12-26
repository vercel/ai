import type {
  OpenResponsesProviderMetadata,
  OpenResponsesReasoningProviderMetadata,
  OpenResponsesTextProviderMetadata,
} from '@ai-sdk/open-responses';

export type MetaResponsesProviderMetadata = {
  meta: Omit<OpenResponsesProviderMetadata, 'responseId'> & {
    responseId?: string | null;
  };
};

export type MetaResponsesReasoningProviderMetadata = {
  meta: {
    itemId: string;
    reasoningEncryptedContent?: string | null;
    reasoningSummary?: OpenResponsesReasoningProviderMetadata['reasoningSummary'];
    reasoningContent?: OpenResponsesReasoningProviderMetadata['reasoningContent'];
  };
};

export type MetaResponsesTextProviderMetadata = {
  meta: Omit<OpenResponsesTextProviderMetadata, 'phase'> & {
    phase?: 'commentary' | 'final_answer' | null;
  };
};

/**
 * @deprecated Meta does not emit document source provider metadata. Retained
 * for backwards compatibility until the next major release.
 */
export type MetaResponsesSourceDocumentProviderMetadata = {
  meta:
    | {
        type: 'file_search';
        fileId: string;
      }
    | {
        type: 'file_citation';
        fileId: string;
        index: number;
      }
    | {
        type: 'container_file_citation';
        fileId: string;
        containerId: string;
      }
    | {
        type: 'file_path';
        fileId: string;
        index: number;
      };
};
