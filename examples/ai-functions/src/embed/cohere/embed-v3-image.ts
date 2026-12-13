import { cohere, type CohereEmbeddingModelOptions } from '@ai-sdk/cohere';
import { embed } from 'ai';
import { readFileSync } from 'fs';
import { run } from '../../lib/run';

run(async () => {
  const image = readFileSync('./data/comic-cat.png').toString('base64');

  const { embedding, usage, warnings } = await embed({
    model: cohere.embedding('embed-english-v3.0'),
    // Embed v3.0 models embed a single image without text:
    value: '',
    providerOptions: {
      cohere: {
        inputType: 'image',
        content: [
          [
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${image}` },
            },
          ],
        ],
      } satisfies CohereEmbeddingModelOptions,
    },
  });

  console.log('embedding length:', embedding.length);
  console.log(embedding.slice(0, 5));
  console.log(usage);
  console.log(warnings);
});
