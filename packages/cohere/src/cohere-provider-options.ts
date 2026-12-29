import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type {
  CohereEmbeddingModelDefinitions,
  CohereLanguageModelDefinitions,
  CohereRerankingModelDefinitions,
  CohereTranscriptionModelDefinitions,
} from './cohere-model-catalog';

type CohereLanguageUnsupportedKeys<Row> =
  | (Row extends { readonly reasoning: false } ? 'thinking' : never)
  | (Row extends { readonly safetyModes: false } ? 'safetyMode' : never)
  | (Row extends { readonly citations: false } ? 'citationOptions' : never)
  | (Row extends { readonly strictTools: false } ? 'strictTools' : never)
  | (Row extends { readonly logprobs: false } ? 'logprobs' : never);

type CohereLanguageOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row, CohereLanguageUnsupportedKeys<Row>>;

/** Model-aware Cohere language provider options derived from the model catalog. */
export type CohereModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? CohereLanguageOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<CohereLanguageModelDefinitions, MODEL_ID>
      >
    : never;

type CohereEmbeddingUnsupportedKeys<Row> =
  | (Row extends { readonly dimensions: readonly [number] }
      ? 'outputDimension'
      : never)
  | (Row extends { readonly images: false } ? 'content' : never);

type CohereEmbeddingNarrowedValues<Row> = {
  embeddingType: Row extends { readonly embeddingTypes: readonly ['float'] }
    ? 'float'
    : string;
};

type CohereEmbeddingOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      CohereEmbeddingUnsupportedKeys<Row>,
      CohereEmbeddingNarrowedValues<Row>
    >;

/** Model-aware Cohere embedding provider options derived from the model catalog. */
export type CohereEmbeddingModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? CohereEmbeddingOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<CohereEmbeddingModelDefinitions, MODEL_ID>
      >
    : never;

type CohereRerankingOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row>;

/** Model-aware Cohere reranking provider options derived from the model catalog. */
export type CohereRerankingModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? CohereRerankingOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<CohereRerankingModelDefinitions, MODEL_ID>
      >
    : never;

type CohereTranscriptionOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      never,
      {
        transcriptMode: Row extends { readonly cleanTranscripts: false }
          ? 'verbatim'
          : string;
      }
    >;

/** Model-aware Cohere transcription provider options derived from the model catalog. */
export type CohereTranscriptionModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? CohereTranscriptionOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<CohereTranscriptionModelDefinitions, MODEL_ID>
      >
    : never;
