import { openai } from '@ai-sdk/openai';
import { generateText, uploadFile } from 'ai';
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

    const firstTurn = await generateText({
      model: openai('gpt-6.3-astra'),
      tools,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: {
                type: 'reference',
                reference: uploaded.providerReference,
              },
            },
            {
              type: 'text',
              text: 'Describe what happens in this video, including approximate timestamps.',
            },
          ],
        },
      ],
    });

    console.log('Turn 1:', firstTurn.text);

    const followUp = await generateText({
      model: openai('gpt-6.3-astra'),
      tools,
      prompt:
        'Referring back to the same video, what stands out most near the end?',
      providerOptions: {
        openai: { previousResponseId: firstTurn.finalStep.response.id },
      },
    });

    console.log('Turn 2:', followUp.text);
  } finally {
    await files.deleteFile?.({
      file: uploaded.providerReference,
    });
  }
});
