import { describe, expect, it } from 'vitest';
import type { AnthropicUsageIteration } from './convert-anthropic-messages-usage';
import { mapAnthropicUsageIteration } from './map-anthropic-usage-iteration';

const advisor: AnthropicUsageIteration = {
  type: 'advisor_message',
  model: 'claude-opus-4-8',
  input_tokens: 100,
  output_tokens: 10,
  cache_creation_input_tokens: 20,
};

describe('mapAnthropicUsageIteration', () => {
  it.each([
    { fiveMinutes: 13, oneHour: 7 },
    { fiveMinutes: 0, oneHour: 20 },
  ])(
    'maps a $fiveMinutes/$oneHour cache-write split',
    ({ fiveMinutes, oneHour }) => {
      expect(
        mapAnthropicUsageIteration({
          ...advisor,
          cache_creation: {
            ephemeral_5m_input_tokens: fiveMinutes,
            ephemeral_1h_input_tokens: oneHour,
          },
        }),
      ).toEqual({
        type: 'advisor_message',
        model: 'claude-opus-4-8',
        inputTokens: 100,
        outputTokens: 10,
        cacheCreationInputTokens: 20,
        cacheCreation: {
          ephemeral5mInputTokens: fiveMinutes,
          ephemeral1hInputTokens: oneHour,
        },
      });
    },
  );

  it.each([
    { label: 'missing', value: undefined },
    { label: 'null', value: null },
    {
      label: 'all zero',
      value: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
    },
    { label: 'malformed', value: { ephemeral_1h_input_tokens: '20' } },
    { label: 'negative', value: { ephemeral_1h_input_tokens: -1 } },
  ])('omits a $label breakdown', ({ value }) => {
    const iteration = mapAnthropicUsageIteration({
      ...advisor,
      ...(value !== undefined ? { cache_creation: value } : {}),
    });
    expect(iteration.cacheCreationInputTokens).toBe(20);
    expect(iteration).not.toHaveProperty('cacheCreation');
  });
});
