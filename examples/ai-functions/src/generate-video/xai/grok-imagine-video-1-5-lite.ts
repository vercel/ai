import { xai, type XaiVideoModelOptions } from '@ai-sdk/xai';
import { experimental_generateVideo as generateVideo } from 'ai';
import { presentVideos } from '../../lib/present-video';
import { run } from '../../lib/run';
import { withSpinner } from '../../lib/spinner';

run(async () => {
  const { video, warnings } = await withSpinner(
    'Generating xAI text-to-video with grok-imagine-video-1.5-lite...',
    () =>
      generateVideo({
        model: xai.video('grok-imagine-video-1.5-lite'),
        prompt:
          'A glowing crystal-powered rocket launching from the red dunes of Mars.',
        aspectRatio: '16:9',
        duration: 3,
        providerOptions: {
          xai: {
            resolution: '1080p',
            pollTimeoutMs: 600000,
          } satisfies XaiVideoModelOptions,
        },
      }),
  );

  console.log('Warnings:', warnings);
  await presentVideos([video]);
});
