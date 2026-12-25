import { googleVertexOpenAI } from '@ai-sdk/google-vertex/openai';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: googleVertexOpenAI('gpt-6.1-sol'),
    prompt: 'Invent a new holiday and describe its traditions.',
    providerOptions: {
      openai: {
        reasoningEffort: 'medium',
        store: false,
      },
    },
  });

  for await (const textPart of result.textStream) {
    process.stdout.write(textPart);
  }

  console.log();
  console.log('Token usage:', await result.usage);
  console.log('Finish reason:', await result.finishReason);
});
