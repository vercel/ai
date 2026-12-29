import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { DeepSeekLanguageModelDefinitions } from './deepseek-model-catalog';

type RowReasoningEffort<Row> = Row extends {
  readonly reasoningEfforts: readonly (infer EFFORT extends string)[];
}
  ? EFFORT
  : string;

type DeepSeekNarrowedOptionValues<Row> = {
  reasoningEffort: RowReasoningEffort<Row>;
};

type DeepSeekOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      never,
      DeepSeekNarrowedOptionValues<Row>
    >;

/**
 * Model-aware DeepSeek provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type DeepSeekModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? DeepSeekOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<DeepSeekLanguageModelDefinitions, MODEL_ID>
      >
    : never;
