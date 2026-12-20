import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { GroqLanguageModelDefinitions } from './groq-model-catalog';

type GroqUnsupportedOptionKeys<Row> =
  | (Row extends { readonly jsonSchema: false }
      ? 'structuredOutputs' | 'strictJsonSchema'
      : never)
  | (Row extends { readonly functionTools: false }
      ? 'parallelToolCalls'
      : never);

type GroqNarrowedOptionValues<Row> = {
  reasoningEffort: Row extends { readonly reasoning: 'optional' }
    ? 'none' | 'default'
    : Row extends { readonly reasoning: 'always' }
      ? 'low' | 'medium' | 'high'
      : string;
};

type GroqOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      GroqUnsupportedOptionKeys<Row>,
      GroqNarrowedOptionValues<Row>
    >;

/**
 * Model-aware Groq provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type GroqModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? GroqOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<GroqLanguageModelDefinitions, MODEL_ID>
      >
    : never;
