import {
  google,
  type GoogleFilePartOptions,
  type GoogleLanguageModelOptions,
} from '@ai-sdk/google';
import { generateText } from 'ai';
import { readFileSync } from 'node:fs';
import { presentImages } from '../../lib/present-image';
import { run } from '../../lib/run';

run(async () => {
  // Only the white pixels of the mask (here, the pool) may change.
  const result = await generateText({
    model: google('gemini-nano-banana-3'),
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            data: readFileSync('./data/sunlit_lounge.png'),
            mediaType: 'image/png',
            providerOptions: {
              google: {
                imageMetadata: { referenceType: 'BASE_IMAGE' },
              } satisfies GoogleFilePartOptions,
            },
          },
          {
            type: 'file',
            data: readFileSync('./data/sunlit_lounge_mask_black_white.png'),
            mediaType: 'image/png',
            providerOptions: {
              google: {
                imageMetadata: { referenceType: 'MASK' },
              } satisfies GoogleFilePartOptions,
            },
          },
          {
            type: 'text',
            text: 'Add a pink flamingo floating in the pool, matching the soft daylight.',
          },
        ],
      },
    ],
    providerOptions: {
      google: {
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: { imageSize: '1K' },
      } satisfies GoogleLanguageModelOptions,
    },
  });

  await presentImages(
    result.files.filter(file => file.mediaType.startsWith('image/')),
  );
});
