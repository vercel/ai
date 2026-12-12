/**
 * OpenAI Responses API audio understanding with `gpt-6.3-astra`.
 *
 * Prerequisites:
 * - Set `OPENAI_API_KEY` in your environment (or `examples/ai-functions/.env`)
 *   with access to `gpt-6.3-astra`.
 *
 * Run from `examples/ai-functions`:
 *   pnpm tsx src/generate-text/openai/audio-understanding.ts
 */
import { openai } from '@ai-sdk/openai';
import { generateText, type ModelMessage } from 'ai';
import { readFile } from 'node:fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const audioData = await readFile('./data/galileo.mp3');

  const initialMessages: ModelMessage[] = [
    {
      role: 'user',
      content: [
        {
          type: 'file',
          mediaType: 'audio/mpeg',
          data: audioData,
        },
        {
          type: 'text',
          text: 'What is the speaker talking about in this recording?',
        },
      ],
    },
  ];

  const firstTurn = await generateText({
    model: openai('gpt-6.3-astra'),
    messages: initialMessages,
  });

  console.log('Turn 1:', firstTurn.text);

  const followUp = await generateText({
    model: openai('gpt-6.3-astra'),
    messages: [
      ...initialMessages,
      ...firstTurn.response.messages,
      {
        role: 'user',
        content:
          'Referring back to the same recording, quote one specific detail or phrase the speaker used.',
      },
    ],
  });

  console.log('Turn 2:', followUp.text);
});
