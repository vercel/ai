import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { AmazonBedrockEmbeddingModelDefinitions } from './amazon-bedrock-model-catalog';

type EmbeddingUnsupportedKeys<Row> =
  | (Row extends { readonly family: 'titan'; readonly customDimensions: true }
      ? never
      : 'dimensions' | 'normalize')
  | (Row extends { readonly family: 'nova' }
      ? never
      : 'embeddingDimension' | 'embeddingPurpose')
  | (Row extends { readonly family: 'cohere' } ? never : 'inputType')
  | (Row extends { readonly family: 'titan' } ? 'truncate' : never)
  | (Row extends { readonly family: 'cohere'; readonly customDimensions: true }
      ? never
      : 'outputDimension');

type EmbeddingOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row, EmbeddingUnsupportedKeys<Row>>;

/** Model-aware Amazon Bedrock embedding provider options derived from the catalog. */
export type AmazonBedrockEmbeddingModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? EmbeddingOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<AmazonBedrockEmbeddingModelDefinitions, MODEL_ID>
      >
    : never;
