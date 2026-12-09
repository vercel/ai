import { meta } from '@ai-sdk/meta';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const { image } = await generateImage({
    model: meta.image('muse-image-1.0'),
    prompt: 'A salamander at dusk in a forest pond surrounded by fireflies.',
  });

  await presentImages([image]);
});
