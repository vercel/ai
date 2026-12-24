import { describe, expect, it } from 'vitest';
import { getAlibabaLanguageModelEntry } from './alibaba-model-catalog';

describe('getAlibabaLanguageModelEntry reasoning', () => {
  it('declares no effort list for a thinking-budget model', () => {
    const { reasoning } =
      getAlibabaLanguageModelEntry('qwen-plus').capabilities.language;

    expect(reasoning).not.toHaveProperty('efforts');
    expect(reasoning.portableEfforts).toStrictEqual([]);
  });

  it('declares the accepted efforts for a model with known levels', () => {
    const { reasoning } =
      getAlibabaLanguageModelEntry('glm-5.3').capabilities.language;

    expect(reasoning).toMatchObject({
      efforts: ['low', 'high', 'max'],
      portableEfforts: ['low', 'high', 'max'],
    });
  });

  it.each([
    [
      'qwen3.7-max-2026-09-01',
      ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
    ],
    ['qwen3-max-2026-01-23', []],
    ['kimi-k3.1-pro', undefined],
  ])('resolves the unlisted model %s', (modelId, portableEfforts) => {
    expect(
      getAlibabaLanguageModelEntry(modelId).capabilities.language.reasoning
        .portableEfforts,
    ).toStrictEqual(portableEfforts);
  });
});
