import { describe, expect, it } from 'vitest';
import { getCohereChatProviderMetadata } from './cohere-chat-provider-metadata';

describe('getCohereChatProviderMetadata', () => {
  it('returns the billed units next to the token usage', () => {
    expect(
      getCohereChatProviderMetadata({
        billed_units: { input_tokens: 5, output_tokens: 1 },
      }),
    ).toEqual({
      providerMetadata: {
        cohere: { billedUnits: { inputTokens: 5, outputTokens: 1 } },
      },
    });
  });

  it('returns search units and classifications when Cohere bills them', () => {
    expect(
      getCohereChatProviderMetadata({
        billed_units: {
          classifications: 2,
          input_tokens: 10,
          output_tokens: null,
          search_units: 1,
        },
      }),
    ).toEqual({
      providerMetadata: {
        cohere: {
          billedUnits: { classifications: 2, inputTokens: 10, searchUnits: 1 },
        },
      },
    });
  });

  it('returns no metadata without billed units', () => {
    expect(getCohereChatProviderMetadata({ billed_units: {} })).toEqual({});
    expect(getCohereChatProviderMetadata({ billed_units: null })).toEqual({});
    expect(getCohereChatProviderMetadata(undefined)).toEqual({});
  });
});
