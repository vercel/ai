import { xai, type XaiImageModelOptions } from '@ai-sdk/xai';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const { image, providerMetadata } = await generateImage({
    model: xai.image('grok-imagine-image'),
    prompt: 'A salamander at dusk in a forest pond surrounded by fireflies.',
    providerOptions: {
      xai: {
        storageOptions: {
          filename: 'salamander.jpg',
          expiresAfter: 86_400,
          publicUrl: { expiresAfter: 3_600 },
        },
      } satisfies XaiImageModelOptions,
    },
  });

  console.log('xAI metadata:', providerMetadata.xai);
  await presentImages([image]);
});
