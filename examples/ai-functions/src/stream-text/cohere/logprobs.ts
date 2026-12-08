import { cohere, type CohereLanguageModelOptions } from '@ai-sdk/cohere';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: cohere('command-r-08-2024'),
    prompt: 'Write one short sentence about San Francisco.',
    providerOptions: {
      cohere: { logprobs: true } satisfies CohereLanguageModelOptions,
    },
  });

  for await (const textPart of result.textStream) {
    process.stdout.write(textPart);
  }

  console.log();
  console.log();
  console.log('Logprobs:', (await result.providerMetadata)?.cohere?.logprobs);
});
