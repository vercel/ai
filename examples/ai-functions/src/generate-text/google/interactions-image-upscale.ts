import {
  google,
  type GoogleLanguageModelInteractionsOptions,
} from '@ai-sdk/google';
import { generateText } from 'ai';
import { readFileSync } from 'node:fs';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  // Upscaling takes image-only input: no text prompt.
  const result = await generateText({
    model: google.interactions('gemini-nano-banana-3'),
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: readFileSync('./data/comic-cat.png'),
            mediaType: 'image/png',
          },
        ],
      },
    ],
    providerOptions: {
      google: {
        imageTask: 'upscale',
        responseFormat: [{ type: 'image', imageSize: '2K' }],
      } satisfies GoogleLanguageModelInteractionsOptions,
    },
  });

  await presentImages(
    result.files.filter(file => file.mediaType.startsWith('image/')),
  );
});
