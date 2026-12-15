import { xai } from '@ai-sdk/xai';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: xai.responses('grok-4.7'),
    prompt: 'What documents do you have access to?',
    tools: {
      file_search: xai.tools.fileSearch({
        vectorStoreIds: ['collection_your-id-here'],
      }),
    },
  });

  for await (const part of result.textStream) {
    process.stdout.write(part);
  }
});
