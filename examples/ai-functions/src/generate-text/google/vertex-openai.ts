import { googleVertexOpenAI } from '@ai-sdk/google-vertex/openai';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: googleVertexOpenAI('gpt-6-luna'),
    prompt: 'What is the meaning of life?',
    providerOptions: {
      openai: {
        store: false,
      },
    },
  });

  console.log(result.text);
  console.log();
  console.log('Token usage:', result.usage);
  console.log('Finish reason:', result.finishReason);
});
