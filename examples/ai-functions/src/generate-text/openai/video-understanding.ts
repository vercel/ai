/**
 * OpenAI Responses API video understanding with `gpt-6.3-astra`.
 *
 * Prerequisites:
 * - Set `OPENAI_API_KEY` in your environment (or `examples/ai-functions/.env`)
 *   with access to `gpt-6.3-astra` and the `video_read` tool.
 *
 * Run from `examples/ai-functions`:
 *   pnpm tsx src/generate-text/openai/video-understanding.ts
 */
import { openai } from '@ai-sdk/openai';
import { generateText, type ModelMessage, uploadFile } from 'ai';
import { readFile } from 'node:fs/promises';
import { run } from '../../lib/run';

run(async () => {
  const files = openai.files();
  const uploaded = await uploadFile({
    api: files,
    data: await readFile('./data/prudence.mp4'),
    filename: 'prudence.mp4',
    mediaType: 'video/mp4',
    providerOptions: {
      openai: { purpose: 'user_data' },
    },
  });

  try {
    const tools = {
      video_read: openai.tools.videoRead({ execution: 'server' }),
    };

    const initialMessages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'video/mp4',
            data: { type: 'reference', reference: uploaded.providerReference },
          },
          {
            type: 'text',
            text: 'Describe what happens in this video, including approximate timestamps.',
          },
        ],
      },
    ];

    const firstTurn = await generateText({
      model: openai('gpt-6.3-astra'),
      tools,
      messages: initialMessages,
    });

    console.log('Turn 1:', firstTurn.text);

    const followUp = await generateText({
      model: openai('gpt-6.3-astra'),
      tools,
      messages: [
        ...initialMessages,
        ...firstTurn.response.messages,
        {
          role: 'user',
          content:
            'Referring back to the same video, what stands out most near the end?',
        },
      ],
    });

    console.log('Turn 2:', followUp.text);
  } finally {
    await files.deleteFile?.({
      file: uploaded.providerReference,
    });
  }
});
