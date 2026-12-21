import { openai } from '@ai-sdk/openai';
import { stepCountIs, streamText } from 'ai';
import {
  readSlideshow,
  slideshowMessage,
} from '../../lib/openai-video-slideshow';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: openai('gpt-6.3-astra'),
    messages: [slideshowMessage],
    tools: {
      video_read: openai.tools.videoRead({
        execution: 'client',
        execute: readSlideshow,
      }),
    },
    stopWhen: stepCountIs(5),
  });

  for await (const text of result.textStream) {
    process.stdout.write(text);
  }
  console.log();
});
