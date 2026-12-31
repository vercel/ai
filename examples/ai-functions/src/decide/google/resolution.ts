import {
  google,
  type GoogleDecisionFileOptions,
  type GoogleDecisionModelOptions,
} from '@ai-sdk/google';
import { experimental_decide } from 'ai';
import { readFileSync } from 'node:fs';
import { run } from '../../lib/run';

run(async () => {
  const result = await experimental_decide({
    model: google.decisionModel('gemini-decision-1'),
    state: [
      {
        type: 'file',
        mediaType: 'image/png',
        data: readFileSync('data/comic-cat.png'),
        providerOptions: {
          google: {
            resolution: 'ultra_high',
          } satisfies GoogleDecisionFileOptions,
        },
      },
      {
        type: 'file',
        mediaType: 'application/pdf',
        data: readFileSync('data/ai.pdf'),
      },
    ],
    questions: {
      cat: { type: 'boolean', instructions: 'Does the image show a cat?' },
      aboutAi: {
        type: 'boolean',
        instructions: 'Is the document about artificial intelligence?',
      },
    },
    providerOptions: {
      google: {
        mediaResolution: 'low',
      } satisfies GoogleDecisionModelOptions,
    },
  });
  console.log('Answers:', result.answers);
  console.log('Usage:', result.providerMetadata?.google?.usage);
});
