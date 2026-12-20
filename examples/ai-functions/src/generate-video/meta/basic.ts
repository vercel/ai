import { meta, type MetaVideoModelOptions } from '@ai-sdk/meta';
import { experimental_generateVideo as generateVideo } from 'ai';
import { presentVideos } from '../../lib/present-video';
import { run } from '../../lib/run';
import { withSpinner } from '../../lib/spinner';

run(async () => {
  const { videos, providerMetadata } = await withSpinner(
    'Generating video with Meta Muse Video 2...',
    () =>
      generateVideo({
        model: meta.video('muse-video-2.0'),
        prompt:
          'A paper boat floats gently down a calm forest stream in warm morning sunlight. Static camera, soft water sounds.',
        duration: 4,
        aspectRatio: '16:9',
        providerOptions: {
          meta: {
            // Meta recommends an end-user identifier and requires one for some accounts.
            safetyIdentifier: 'ai-sdk-example',
          } satisfies MetaVideoModelOptions,
        },
      }),
  );

  console.log('Meta video metadata:', providerMetadata.meta);
  await presentVideos(videos);
});
