import { google } from '@ai-sdk/google';
import { experimental_decide } from 'ai';
import { readFileSync } from 'node:fs';
import { run } from '../../lib/run';

run(async () => {
  const result = await experimental_decide({
    model: google.decisionModel('gemini-decision-2'),
    state: [
      { type: 'text', text: 'Inspect the animal in this picture.' },
      {
        type: 'file',
        mediaType: 'image/png',
        data: readFileSync('data/comic-cat.png'),
      },
    ],
    questions: {
      cat: { type: 'boolean', instructions: 'Does the image show a cat?' },
      dog: { type: 'boolean', instructions: 'Does the image show a dog?' },
    },
  });
  console.log('Answers:', result.answers);
  console.log('Provider metadata:', result.providerMetadata);
  console.log('Usage:', result.usage);
});
