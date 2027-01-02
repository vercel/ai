import {
  vertex,
  type GoogleVertexEmbeddingModelOptions,
} from '@ai-sdk/google-vertex';
import { embed } from 'ai';
import { readFileSync } from 'fs';
import { run } from '../../lib/run';

run(async () => {
  const imageData = readFileSync('./data/comic-cat.png').toString('base64');

  const { embedding, usage, providerMetadata, warnings } = await embed({
    model: vertex.embeddingModel('gemini-embedding-2'),
    value: 'a comic cat',
    providerOptions: {
      vertex: {
        content: [
          [
            {
              inlineData: {
                mimeType: 'image/png',
                data: imageData,
              },
            },
          ],
        ],
      } satisfies GoogleVertexEmbeddingModelOptions,
    },
  });

  console.log('embedding length:', embedding.length);
  console.log(usage);
  console.log(JSON.stringify(providerMetadata, null, 2));
  console.log(warnings);
});
