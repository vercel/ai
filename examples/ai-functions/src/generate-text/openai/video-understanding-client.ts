import { openai } from '@ai-sdk/openai';
import { generateText, stepCountIs } from 'ai';
import {
  readSlideshow,
  slideshowMessage,
} from '../../lib/openai-video-slideshow';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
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

  console.log(result.text);
});
