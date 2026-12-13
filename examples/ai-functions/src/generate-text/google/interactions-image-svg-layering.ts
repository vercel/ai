import {
  google,
  type GoogleLanguageModelInteractionsOptions,
} from '@ai-sdk/google';
import { generateText } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: google.interactions('gemini-nano-banana-3'),
    prompt:
      "A minimalist mid-century modern poster for a jazz festival in Paris, bold geometric saxophone silhouette, warm terracotta, navy, and cream palette, clean title 'PARIS JAZZ'.",
    providerOptions: {
      google: {
        imageTask: 'svg_layering',
        responseFormat: [
          { type: 'image', aspectRatio: '3:4', imageSize: '1K' },
        ],
      } satisfies GoogleLanguageModelInteractionsOptions,
    },
  });

  // A layered SVG (image/svg+xml) followed by a flattened PNG preview.
  const images = result.files.filter(file =>
    file.mediaType.startsWith('image/'),
  );
  console.log(
    'Images:',
    images.map(image => image.mediaType),
  );
  await presentImages(images);
});
