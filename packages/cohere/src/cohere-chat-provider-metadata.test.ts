import { describe, expect, it } from 'vitest';
import { getCohereChatProviderMetadata } from './cohere-chat-provider-metadata';

describe('getCohereChatProviderMetadata', () => {
  it('returns the billed units next to the token usage', () => {
    expect(
      getCohereChatProviderMetadata({
        logprobs: undefined,
        usage: {
          billed_units: { input_tokens: 5, output_tokens: 1 },
          cached_tokens: 464,
          tokens: { input_tokens: 500, output_tokens: 4 },
        },
      }),
    ).toEqual({
      cohere: { billedUnits: { inputTokens: 5, outputTokens: 1 } },
    });
  });

  it('returns search units and classifications when Cohere bills them', () => {
    expect(
      getCohereChatProviderMetadata({
        logprobs: undefined,
        usage: {
          billed_units: {
            classifications: 2,
            input_tokens: 10,
            output_tokens: null,
            search_units: 1,
          },
        },
      }),
    ).toEqual({
      cohere: {
        billedUnits: { classifications: 2, inputTokens: 10, searchUnits: 1 },
      },
    });
  });

  it('returns no metadata without billed units or log probabilities', () => {
    expect(
      getCohereChatProviderMetadata({
        logprobs: undefined,
        usage: { billed_units: {}, tokens: { input_tokens: 3 } },
      }),
    ).toBeUndefined();
    expect(
      getCohereChatProviderMetadata({ logprobs: undefined, usage: undefined }),
    ).toBeUndefined();
  });

  it('returns the log probabilities without billed units', () => {
    const logprobs = [{ logprobs: [-0.1], text: 'Hi', token_ids: [1] }];

    expect(getCohereChatProviderMetadata({ logprobs, usage: null })).toEqual({
      cohere: { logprobs },
    });
  });
});
