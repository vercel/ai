import { readFileSync } from 'node:fs';
import { meta, type MetaImageModelOptions } from '@ai-sdk/meta';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const imageBuffer = readFileSync('data/comic-cat.png');

  console.log('INPUT IMAGE:');
  await presentImages([
    {
      uint8Array: new Uint8Array(imageBuffer),
      base64: '',
      mediaType: 'image/png',
    },
  ]);

  const prompt = 'Turn the cat into a golden retriever dog';
  console.log(`PROMPT: ${prompt}`);

  const { images } = await generateImage({
    model: meta.image('muse-image-1.0'),
    prompt: {
      text: prompt,
      images: [imageBuffer],
    },
    providerOptions: {
      meta: {
        outputFormat: 'png',
        reasoningStrength: 'low',
        user: 'ai-sdk-example',
      } satisfies MetaImageModelOptions,
    },
  });

  console.log('OUTPUT IMAGE:');
  await presentImages(images);
});
