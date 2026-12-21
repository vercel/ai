import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { AnthropicLanguageModelDefinitions } from './anthropic-model-catalog';

type RowReasoningEffort<Row> = Row extends {
  readonly reasoningEfforts: readonly (infer EFFORT extends string)[];
}
  ? [EFFORT] extends [never]
    ? string
    : EFFORT
  : string;

type AnthropicUnsupportedOptionKeys<Row> = Row extends {
  readonly reasoningEfforts: readonly [];
}
  ? 'effort'
  : never;

type AnthropicNarrowedOptionValues<Row> = {
  effort: RowReasoningEffort<Row>;
  structuredOutputMode: Row extends { readonly forcedToolUse: false }
    ? 'auto' | 'outputFormat'
    : string;
};

type AnthropicOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      AnthropicUnsupportedOptionKeys<Row>,
      AnthropicNarrowedOptionValues<Row>
    >;

/**
 * Model-aware Anthropic provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type AnthropicModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? AnthropicOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<AnthropicLanguageModelDefinitions, MODEL_ID>
      >
    : never;
