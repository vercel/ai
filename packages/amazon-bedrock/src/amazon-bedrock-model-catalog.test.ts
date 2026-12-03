import { describe, expect, it } from 'vitest';
import {
  amazonBedrockModelCatalog,
  getAmazonBedrockLanguageModelEntry,
} from './amazon-bedrock-model-catalog';

describe('Amazon Ergo', () => {
  it.each(['us.amazon.ergo-1.0', 'global.amazon.ergo-1.0'])(
    'should declare the capabilities of %s',
    modelId => {
      expect(
        amazonBedrockModelCatalog[modelId].capabilities.language,
      ).toMatchObject({
        inputs: { image: false },
        objectGeneration: true,
        tools: { usage: true, streaming: true },
        reasoning: { support: true },
        sampling: { temperature: false, topP: false },
      });
    },
  );

  it.each([
    'us.amazon.ergo-1.0',
    'global.amazon.ergo-1.0',
    // not listed in the catalog
    'arn:aws:bedrock:us-east-1:123456789012:inference-profile/global.amazon.ergo-1.0',
  ])('should resolve the request configuration of %s', modelId => {
    expect(
      getAmazonBedrockLanguageModelEntry(modelId).requestConfig.language,
    ).toMatchObject({
      claude: false,
      reasoningEffort: 'reasoning.effort:low-max',
      rejectedSettings: ['temperature', 'topP', 'stopSequences'],
      toolCallIdFormat: 'any',
    });
  });

  it('should not treat other Amazon models as Amazon Ergo', () => {
    expect(
      getAmazonBedrockLanguageModelEntry('us.amazon.nova-pro-v1:0')
        .requestConfig.language,
    ).toMatchObject({ reasoningEffort: 'unknown', rejectedSettings: [] });
  });
});
