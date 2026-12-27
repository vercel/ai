import { cohere } from '@ai-sdk/cohere';
import { generateText } from 'ai';
import fs from 'node:fs';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: cohere('command-a-plus-05-2026'),
    reasoning: 'low',
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Which animal is in the image, and what is it doing?',
          },
          {
            type: 'file',
            mediaType: 'image',
            data: fs.readFileSync('./data/comic-cat.png').toString('base64'),
          },
        ],
      },
    ],
  });

  console.log('Reasoning:');
  console.log(result.reasoningText);
  console.log();

  console.log('Text:');
  console.log(result.text);
  console.log();

  console.log('Token usage:', result.usage);
  console.log('Finish reason:', result.finishReason);
});
