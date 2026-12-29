import { lazySchema, zodSchema } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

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
      meta: z
        .object({
          billed_units: z
            .object({
              input_tokens: z.number().nullish(),
              output_tokens: z.number().nullish(),
              search_units: z.number().nullish(),
              classifications: z.number().nullish(),
            })
            .nullish(),
        })
        .nullish(),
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
