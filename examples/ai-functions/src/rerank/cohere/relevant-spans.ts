import {
  cohere,
  type CohereRerankingModelOptions,
  type CohereRerankingProviderMetadata,
} from '@ai-sdk/cohere';
import { rerank } from 'ai';
import { run } from '../../lib/run';

const documents = [
  'Carson City is the capital city of the American state of Nevada.',
  'The Commonwealth of the Northern Mariana Islands is a group of islands in the Pacific Ocean. Its capital is Saipan.',
  'Capitalization or capitalisation in English grammar is the use of a capital letter at the start of a word. English usage varies from capitalization in other languages.',
  'Washington, D.C. (also known as simply Washington or D.C., and officially as the District of Columbia) is the capital of the United States. It is a federal district.',
  'Capital gains are profits from the sale of an asset such as stocks or real estate. In the United States, long-term capital gains are taxed at lower rates than ordinary income.',
];

run(async () => {
  const result = await rerank({
    model: cohere.reranking('rerank-v5.0-pro'),
    documents,
    query: 'What is the capital of the United States?',
    topN: 3,
    providerOptions: {
      cohere: {
        relevantSpans: { threshold: 0.1, maxSpans: 3 },
      } satisfies CohereRerankingModelOptions,
    },
  });

  const { relevantSpans } = (
    result.providerMetadata as CohereRerankingProviderMetadata
  ).cohere;

  for (const [rank, { index, spans }] of relevantSpans.entries()) {
    console.log(
      `Document ${index} (score ${result.ranking[rank].score}): ${documents[index]}`,
    );

    // span positions are counted in Unicode code points:
    const characters = Array.from(documents[index]);

    for (const { start, end, score } of spans) {
      console.log(`  ${score}: ${characters.slice(start, end).join('')}`);
    }
  }
});
