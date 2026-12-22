import { alibaba, type AlibabaVideoModelOptions } from '@ai-sdk/alibaba';
import { experimental_generateVideo as generateVideo } from 'ai';
import { presentVideos } from '../../lib/present-video';
import { run } from '../../lib/run';
import { withSpinner } from '../../lib/spinner';

// inputReferences are typed by mediaType: images become reference_image and
// audio becomes reference_audio, referenced in the prompt as Image 1 and
// Audio 1.
run(async () => {
  const { video } = await withSpinner(
    'Generating reference-to-video with happywan...',
    () =>
      generateVideo({
        model: alibaba.video('happywan'),
        prompt: 'The cat from Image 1 recites the speech from Audio 1.',
        resolution: '1280x720',
        duration: 8,
        inputReferences: [
          {
            data: 'https://raw.githubusercontent.com/vercel/ai/refs/heads/main/examples/ai-functions/data/comic-cat.png',
            mediaType: 'image/png',
          },
          {
            data: 'https://raw.githubusercontent.com/vercel/ai/refs/heads/main/examples/ai-functions/data/galileo.mp3',
            mediaType: 'audio/mpeg',
          },
        ],
        providerOptions: {
          alibaba: {
            pollTimeoutMs: 1200000, // 20 minutes
          } satisfies AlibabaVideoModelOptions,
        },
      }),
  );

  await presentVideos([video]);
});
