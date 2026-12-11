import { gmicloud } from '@ai-sdk/gmicloud';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const { images } = await generateImage({
    model: gmicloud.imageModel('gemini-3.1-flash-image-preview'),
    prompt:
      'Studio photograph of a brushed steel trail bottle with an orange cap on warm sandstone.',
    aspectRatio: '4:3',
  });

  await presentImages(images);
});
