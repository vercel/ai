import { cohere, type CohereLanguageModelChatOptions } from '@ai-sdk/cohere';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: cohere('command-r-08-2024'),
    prompt: 'Write one short sentence about San Francisco.',
    providerOptions: {
      cohere: { logprobs: true } satisfies CohereLanguageModelChatOptions,
    },
  });

  console.log(result.text);
  console.log();
  console.log('Logprobs:', result.finalStep.providerMetadata?.cohere?.logprobs);
});
