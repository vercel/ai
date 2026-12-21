import {
  blackForestLabs,
  type BlackForestLabsVideoModelOptions,
} from '@ai-sdk/black-forest-labs';
import { experimental_generateVideo as generateVideo } from 'ai';
import { presentVideos } from '../../lib/present-video';
import { run } from '../../lib/run';
import { withSpinner } from '../../lib/spinner';

// FLUX 3.1 text-to-video in fast mode, which returns sooner than the default
// quality mode.
run(async () => {
  const { video, warnings, providerMetadata } = await withSpinner(
    'Generating FLUX 3.1 video in fast mode...',
    () =>
      generateVideo({
        model: blackForestLabs.video('flux-3.1-video'),
        prompt:
          'A brass clockwork fox spins playfully on a felt miniature stage ' +
          'under a warm tungsten spotlight, stop-motion on twos.',
        aspectRatio: '16:9',
        duration: 5,
        poll: { timeoutMs: 600_000 }, // 10 minutes
        providerOptions: {
          blackForestLabs: {
            mode: 'fast',
            resolution: 'hd',
          } satisfies BlackForestLabsVideoModelOptions,
        },
      }),
  );

  console.log('Warnings:', warnings);
  console.log('Provider metadata:', providerMetadata);
  await presentVideos([video]);
});
