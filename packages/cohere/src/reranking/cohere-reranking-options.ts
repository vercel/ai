import {
  lazySchema,
  zodSchema,
  type FlexibleSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://docs.cohere.com/docs/rerank
export type CohereRerankingModelId =
  | 'rerank-v5.0-pro'
  | 'rerank-v5.0-fast'
  | 'rerank-v3.5'
  | 'rerank-english-v3.0'
  | 'rerank-multilingual-v3.0'
  | (string & {});

export type CohereRerankingModelOptions = {
  /**
   * Long documents will be automatically truncated to the specified number of tokens.
   *
   * @default 4096
   */
  maxTokensPerDoc?: number;

  /**
   * The priority of the request.
   *
   * @default 0
   */
  priority?: number;

  /**
   * Return the spans of each document that are most relevant to the query.
   * Set it to an empty object to use the defaults. Only Rerank 5 and newer
   * models support relevant spans.
   *
   * The spans are returned in `providerMetadata.cohere.relevantSpans`.
   */
  relevantSpans?: {
    /**
     * Only spans with a relevance score above the threshold are returned.
     *
     * @default 0.1
     */
    threshold?: number;

    /**
     * The maximum number of spans per document. All relevant spans are
     * returned when it is not set.
     */
    maxSpans?: number;
  };
};

export const cohereRerankingModelOptionsSchema: FlexibleSchema<CohereRerankingModelOptions> =
  lazySchema(() =>
    zodSchema(
      z.object({
        maxTokensPerDoc: z.number().optional(),
        priority: z.number().optional(),
        relevantSpans: z
          .object({
            threshold: z.number().optional(),
            maxSpans: z.number().optional(),
          })
          .optional(),
      }),
    ),
  );
