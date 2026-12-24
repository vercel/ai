import { google, type GoogleLanguageModelOptions } from '@ai-sdk/google';
import { generateText } from 'ai';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: google('gemini-nano-banana-3'),
    prompt:
      'A brass steampunk compass game icon with crisp silhouette edges, isolated on a transparent background.',
    providerOptions: {
      google: {
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: { background: 'TRANSPARENT', imageSize: '1K' },
      } satisfies GoogleLanguageModelOptions,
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
