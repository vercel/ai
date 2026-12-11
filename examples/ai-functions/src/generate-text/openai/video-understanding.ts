import { openai } from '@ai-sdk/openai';
import { generateText } from 'ai';
import { readFile } from 'node:fs/promises';
import { run } from '../../lib/run';

async function uploadOpenAIFile(filePath: string, filename: string) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is required');
  }

  const formData = new FormData();
  formData.append('purpose', 'user_data');
  formData.append(
    'file',
    new Blob([await readFile(filePath)], { type: 'video/mp4' }),
    filename,
  );

  const response = await fetch('https://api.openai.com/v1/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData,
  });

  if (!response.ok) {
    throw new Error(
      `Failed to upload file: ${response.status} ${await response.text()}`,
    );
  }

  const data = (await response.json()) as { id: string };
  return data.id;
}

async function deleteOpenAIFile(fileId: string) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return;

  await fetch(`https://api.openai.com/v1/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${apiKey}` },
  });
}

run(async () => {
  const fileId = await uploadOpenAIFile('./data/prudence.mp4', 'prudence.mp4');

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
              data: fileId,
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
        openai: { previousResponseId: firstTurn.response.id },
      },
    });

    console.log('Turn 2:', followUp.text);
  } finally {
    await deleteOpenAIFile(fileId);
  }
});
