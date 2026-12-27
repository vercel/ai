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
      'A brass steampunk compass game icon with crisp silhouette edges, isolated on a transparent background.',
    providerOptions: {
      google: {
        responseFormat: [
          { type: 'image', background: 'transparent', imageSize: '1K' },
        ],
      } satisfies GoogleLanguageModelInteractionsOptions,
    },
  });

  const images = result.files.filter(file =>
    file.mediaType.startsWith('image/'),
  );
  console.log(
    'Images:',
    images.map(image => image.mediaType),
  );
  await presentImages(images);
});
