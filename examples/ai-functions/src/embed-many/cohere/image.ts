import { cohere, type CohereEmbeddingModelOptions } from '@ai-sdk/cohere';
import { cosineSimilarity, embedMany } from 'ai';
import { readFileSync } from 'fs';
import { run } from '../../lib/run';

run(async () => {
  const image = readFileSync('./data/comic-cat.png').toString('base64');

  const { embeddings, usage } = await embedMany({
    model: cohere.embedding('embed-v4.0'),
    values: ['', 'A drawing of a cat', 'A photo of a rainy city'],
    providerOptions: {
      cohere: {
        inputType: 'search_document',
        content: [
          // image only, pairs with the first value:
          [
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${image}` },
            },
          ],
          // text only:
          null,
          null,
        ],
      } satisfies CohereEmbeddingModelOptions,
    },
  });

  const [imageEmbedding, catEmbedding, cityEmbedding] = embeddings;

  console.log(
    'image vs "A drawing of a cat":',
    cosineSimilarity(imageEmbedding, catEmbedding),
  );
  console.log(
    'image vs "A photo of a rainy city":',
    cosineSimilarity(imageEmbedding, cityEmbedding),
  );
  console.log(usage);
});
