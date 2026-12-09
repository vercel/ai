import { meta, type MetaImageModelOptions } from '@ai-sdk/meta';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const { image } = await generateImage({
    model: meta.image('muse-image-1.0'),
    prompt: 'A salamander at dusk in a forest pond surrounded by fireflies.',
    providerOptions: {
      meta: {
        // Meta requires an end-user identifier for some accounts.
        user: 'ai-sdk-example',
      } satisfies MetaImageModelOptions,
    },
  });

  await presentImages([image]);
});
