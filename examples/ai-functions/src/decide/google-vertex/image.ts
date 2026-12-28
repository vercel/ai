import {
  createGoogleVertex,
  type GoogleVertexDecisionFileOptions,
} from '@ai-sdk/google-vertex';
import { experimental_decide } from 'ai';
import { readFileSync } from 'node:fs';
import { run } from '../../lib/run';

// Gemini Decisions on Vertex AI is available in `global`, `us`, and `eu`.
const googleVertex = createGoogleVertex({ location: 'global' });

run(async () => {
  const result = await experimental_decide({
    model: googleVertex.decisionModel('gemini-decision-2'),
    state: [
      {
        type: 'file',
        mediaType: 'image/png',
        data: readFileSync('data/comic-cat.png'),
        providerOptions: {
          googleVertex: {
            resolution: 'low',
          } satisfies GoogleVertexDecisionFileOptions,
        },
      },
    ],
    questions: {
      cat: { type: 'boolean', instructions: 'Does the image show a cat?' },
      dog: { type: 'boolean', instructions: 'Does the image show a dog?' },
    },
  });
  console.log('Answers:', result.answers);
  console.log('Usage:', result.providerMetadata?.google?.usage);
});
