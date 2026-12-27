import {
  blackForestLabs,
  type BlackForestLabsImageModelOptions,
} from '@ai-sdk/black-forest-labs';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const { images } = await generateImage({
    model: blackForestLabs.image('flux-3.1-image'),
    prompt:
      'A botanical field notebook with pressed edelweiss and handwritten notes',
    aspectRatio: '3:2',
    providerOptions: {
      blackForestLabs: {
        mode: 'fast',
        resolution: '2MP',
        outputFormat: 'png',
      } satisfies BlackForestLabsImageModelOptions,
    },
  });

  await presentImages(images);
});
