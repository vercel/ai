import {
  bedrock,
  type AmazonBedrockLanguageModelOptions,
} from '@ai-sdk/amazon-bedrock';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: bedrock('global.amazon.ergo-1.0'),
    prompt: 'How many "r"s are in the word "strawberry"?',
    providerOptions: {
      bedrock: {
        reasoningConfig: { maxReasoningEffort: 'low' },
        // the reasoning is returned encrypted unless a summary is requested
        additionalModelRequestFields: { reasoning: { summary: 'auto' } },
      } satisfies AmazonBedrockLanguageModelOptions,
    },
  });

  console.log('Reasoning:');
  console.log(result.reasoningText);
  console.log();

  console.log('Text:');
  console.log(result.text);
  console.log();

  console.log('Token usage:', result.usage);
  console.log('Finish reason:', result.finishReason);
  console.log('Warnings:', result.warnings);
});
