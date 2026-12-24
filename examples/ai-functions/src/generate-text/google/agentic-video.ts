import { google, type GoogleFilePartOptions } from '@ai-sdk/google';
import { generateText } from 'ai';
import { readFileSync } from 'node:fs';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: google('gemini-3.8-flash'),
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'video/mp4',
            data: readFileSync('./data/prudence.mp4'),
            providerOptions: {
              google: {
                mediaProcessing: 'AGENTIC',
              } satisfies GoogleFilePartOptions,
            },
          },
          {
            type: 'text',
            text: 'Briefly describe what happens in this video.',
          },
        ],
      },
    ],
  });

  console.log('TEXT:', result.text);
  console.log(
    'CONTENT TYPES:',
    result.content.map(part => part.type),
  );
  console.log('USAGE:', result.usage);
});
