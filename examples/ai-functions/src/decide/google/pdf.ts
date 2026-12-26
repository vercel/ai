import { google } from '@ai-sdk/google';
import { experimental_decide } from 'ai';
import { readFileSync } from 'node:fs';
import { run } from '../../lib/run';

run(async () => {
  const result = await experimental_decide({
    model: google.decisionModel('gemini-decision-2'),
    state: [
      {
        type: 'file',
        mediaType: 'application/pdf',
        data: readFileSync('data/ai.pdf'),
      },
    ],
    questions: {
      aboutAi: {
        type: 'boolean',
        instructions: 'Is this document about artificial intelligence?',
      },
      kind: {
        type: 'choice',
        instructions: 'What kind of document is this?',
        criteria: {
          article: 'Encyclopedia or news article',
          invoice: 'Invoice or receipt',
          code: 'Source code',
        },
      },
    },
  });
  console.log('Answers:', result.answers);
  console.log('Provider metadata:', result.providerMetadata);
  console.log('Usage:', result.usage);
});
