import { openai, type OpenAIImageModelGenerationOptions } from '@ai-sdk/openai';
import { generateImage } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const { image } = await generateImage({
    model: openai.image('gpt-image-2.6-flare'),
    prompt: 'A minimalist bakery logo for "Field & Flour", flat vector art',
    providerOptions: {
      openai: {
        outputFormat: 'svg',
        svg: {
          model: 'gpt-5.4',
          reasoning: { effort: 'low' },
        },
      } satisfies OpenAIImageModelGenerationOptions,
    },
  });

  console.log('Media type:', image.mediaType);
  console.log('SVG preview:', image.text?.slice(0, 200));

  await presentImages([image]);
});
