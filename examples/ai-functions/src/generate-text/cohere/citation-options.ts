import { cohere, type CohereLanguageModelOptions } from '@ai-sdk/cohere';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  for (const mode of ['ENABLED', 'DISABLED'] as const) {
    const result = await generateText({
      model: cohere('command-a-03-2025'),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Which penguins are the tallest?' },
            {
              type: 'file',
              data: 'Emperor penguins are the tallest penguins, growing up to 122 cm.',
              mediaType: 'text/plain',
              filename: 'tallest-penguins.txt',
            },
          ],
        },
      ],
      providerOptions: {
        cohere: {
          citationOptions: { mode },
        } satisfies CohereLanguageModelOptions,
      },
    });

    console.log(`${mode}:`);
    console.log(result.text);
    console.log('Sources:', result.sources.length);
    console.log();
  }
});
