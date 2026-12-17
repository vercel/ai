import { openai } from '@ai-sdk/openai';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: openai.responses('gpt-6.3-astra'),
    prompt:
      'Schedule a five-week round robin for six teams and verify that no team plays twice in a week.',
    providerOptions: {
      openai: { persistentReasoning: { deadline: '24h' } },
    },
  });

  for await (const text of result.textStream) {
    process.stdout.write(text);
  }
  console.log();
  console.log('OpenAI metadata:', (await result.providerMetadata)?.openai);
});
