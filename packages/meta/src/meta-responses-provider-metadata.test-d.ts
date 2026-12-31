import { describe, expectTypeOf, it } from 'vitest';
import type {
  MetaResponsesProviderMetadata,
  MetaResponsesReasoningProviderMetadata,
  MetaResponsesSourceDocumentProviderMetadata,
  MetaResponsesTextProviderMetadata,
} from './meta-responses-provider-metadata';

describe('meta responses provider metadata types', () => {
  it('preserves optional reasoning fields and nullable encrypted content', () => {
    const encrypted: MetaResponsesReasoningProviderMetadata = {
      meta: {
        itemId: 'rs_1',
        reasoningEncryptedContent: 'Q-PaDgexample',
      },
    };
    const nullable: MetaResponsesReasoningProviderMetadata = {
      meta: {
        itemId: 'rs_2',
        reasoningEncryptedContent: null,
      },
    };

    expectTypeOf(
      encrypted,
    ).toMatchTypeOf<MetaResponsesReasoningProviderMetadata>();
    expectTypeOf(
      nullable,
    ).toMatchTypeOf<MetaResponsesReasoningProviderMetadata>();
  });

  it('preserves nullable phase and responseId fields', () => {
    const response: MetaResponsesProviderMetadata = {
      meta: {
        responseId: null,
      },
    };
    const text: MetaResponsesTextProviderMetadata = {
      meta: {
        itemId: 'msg_1',
        phase: null,
      },
    };

    expectTypeOf(response).toMatchTypeOf<MetaResponsesProviderMetadata>();
    expectTypeOf(text).toMatchTypeOf<MetaResponsesTextProviderMetadata>();
  });

  it('preserves deprecated document source metadata union', () => {
    const source: MetaResponsesSourceDocumentProviderMetadata = {
      meta: {
        type: 'file_search',
        fileId: 'file_1',
      },
    };

    expectTypeOf(
      source,
    ).toMatchTypeOf<MetaResponsesSourceDocumentProviderMetadata>();
  });
});
