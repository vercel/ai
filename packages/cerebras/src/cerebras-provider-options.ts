import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { CerebrasLanguageModelDefinitions } from './cerebras-model-catalog';

type CerebrasUnsupportedOptionKeys<Row> =
  | (Row extends { readonly logprobs: false }
      ? 'logprobs' | 'topLogprobs'
      : never)
  | (Row extends { readonly reasoning: false }
      ? 'reasoningEffort' | 'reasoningFormat'
      : never);

type CerebrasOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row, CerebrasUnsupportedOptionKeys<Row>>;

/** Model-aware Cerebras provider options derived from the model catalog. */
export type CerebrasModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? CerebrasOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<CerebrasLanguageModelDefinitions, MODEL_ID>
      >
    : never;
