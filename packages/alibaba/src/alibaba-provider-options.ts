import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type {
  AlibabaLanguageModelDefinitions,
  AlibabaVideoModelDefinitions,
} from './alibaba-model-catalog';

type AlibabaLanguageUnsupportedKeys<Row> = Row extends {
  readonly preservedThinking: false;
}
  ? 'preserveThinking'
  : never;

type AlibabaLanguageOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row, AlibabaLanguageUnsupportedKeys<Row>>;

/** Model-aware Alibaba language provider options derived from the model catalog. */
export type AlibabaModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? AlibabaLanguageOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<AlibabaLanguageModelDefinitions, MODEL_ID>
      >
    : never;

type AlibabaVideoUnsupportedKeys<Row> =
  | (Row extends { readonly protocol: 'legacy' }
      ? 'media' | 'ratio'
      : 'shotType')
  | (Row extends { readonly protocol: 'wan3' }
      ? never
      : 'referenceTaskType' | 'returnLastFrame' | 'outputFormat')
  | (Row extends { readonly protocol: 'wan27' } ? 'audio' : never)
  | (Row extends { readonly protocol: 'wan27'; readonly mode: 'i2v' }
      ? 'ratio'
      : never);

type AlibabaVideoOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row, AlibabaVideoUnsupportedKeys<Row>>;

/** Model-aware Alibaba video provider options derived from the model catalog. */
export type AlibabaVideoModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? AlibabaVideoOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<AlibabaVideoModelDefinitions, MODEL_ID>
      >
    : never;
