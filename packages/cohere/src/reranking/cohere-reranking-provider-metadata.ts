import type { CohereBilledUnits } from '../cohere-billed-units';

/** Metadata for reranking calls that request relevant spans. */
export type CohereRerankingProviderMetadata = {
  cohere: {
    /** Billed units reported in `meta.billed_units`, also available without spans. */
    billedUnits?: CohereBilledUnits;
    /**
     * The relevant spans of the ranked documents, in the order of the ranking.
     * Returned when the `relevantSpans` provider option is set.
     */
    relevantSpans: Array<{
      /**
       * The index of the document in the original list of documents.
       */
      index: number;

      /**
       * The spans of the document that are most relevant to the query, from
       * most to least relevant. Empty when the model found no relevant span.
       */
      spans: Array<{
        /**
         * The position of the first character of the span in the document,
         * counted in Unicode code points.
         */
        start: number;

        /**
         * The position just past the last character of the span in the
         * document, counted in Unicode code points.
         */
        end: number;

        /**
         * How relevant the span is to the query, between 0 and 1.
         */
        score: number;
      }>;
    }>;
  };
};
