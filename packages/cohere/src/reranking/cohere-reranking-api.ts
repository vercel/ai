import { lazySchema, zodSchema } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import { cohereBilledUnitsSchema } from '../cohere-billed-units';

// https://docs.cohere.com/v2/reference/rerank
export type CohereRerankingInput = {
  model: string;
  query: string;
  documents: string[];
  top_n: number | undefined;
  max_tokens_per_doc: number | undefined;
  priority: number | undefined;
  relevant_spans:
    | {
        mode: 'enabled';
        threshold: number | undefined;
        max_spans: number | undefined;
      }
    | undefined;
};

export const cohereRerankingResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().nullish(),
      // Some compatible endpoints omit meta or use a different shape.
      meta: z
        .object({ billed_units: cohereBilledUnitsSchema().nullish() })
        .nullish()
        .catch(undefined),
      results: z.array(
        z.object({
          index: z.number(),
          relevance_score: z.number(),
          // only returned for documents with at least one relevant span:
          relevant_spans: z
            .array(
              z.object({
                start: z.number(),
                end: z.number(),
                score: z.number(),
              }),
            )
            .nullish(),
        }),
      ),
    }),
  ),
);
