import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { MoonshotAILanguageModelDefinitions } from './moonshotai-model-catalog';

type MoonshotAIUnsupportedOptionKeys<Row> =
  | (Row extends { readonly reasoning: 'effort' | 'unknown' }
      ? never
      : 'reasoningEffort')
  | (Row extends { readonly reasoning: 'none' | 'effort' }
      ? 'thinking'
      : never);

type MoonshotAINarrowedOptionValues<Row> = {
  reasoningEffort: Row extends {
    readonly reasoningEfforts: readonly (infer EFFORT extends string)[];
  }
    ? EFFORT
    : string;
};

type MoonshotAIOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      MoonshotAIUnsupportedOptionKeys<Row>,
      MoonshotAINarrowedOptionValues<Row>
    >;

/** Model-aware MoonshotAI provider options derived from the model catalog. */
export type MoonshotAIModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? MoonshotAIOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<MoonshotAILanguageModelDefinitions, MODEL_ID>
      >
    : never;
