import { google } from '@ai-sdk/google';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: google('gemini-4-hydrogen'),
    prompt: 'Summarize the benefits of static type checking in two sentences.',
    providerOptions: {
      google: {
        cacheControl: {
          mode: 'off',
        },
      },
    },
  });

  console.log(result.text);
  console.log(result.usage);
});
