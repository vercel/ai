import type {
  ExtensibleProviderOptions,
  NarrowByOptionConditions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type {
  OpenAIImageModelEditOptions,
  OpenAIImageModelGenerationOptions,
} from './image/openai-image-model-options';
import type {
  OpenAIEmbeddingModelDefinitions,
  OpenAIModelIds,
  openaiModelDefinitions,
} from './openai-model-catalog';

type OpenAIModelDefinitions = typeof openaiModelDefinitions;

type RowReasoningEffort<Row> = Row extends {
  readonly reasoningEfforts: readonly (infer EFFORT extends string)[];
}
  ? EFFORT
  : string;

type OpenAIUnsupportedOptionKeys<Row> =
  | (Row extends { readonly tools: { readonly usage: false } }
      ? 'maxToolCalls' | 'parallelToolCalls' | 'allowedTools'
      : never)
  | (Row extends { readonly reasoningEfforts: undefined }
      ?
          | 'reasoningEffort'
          | 'reasoningSummary'
          | 'reasoningMode'
          | 'reasoningContext'
      : never)
  | (Row extends { readonly configurationUpdates: false }
      ? 'reasoningEffortUpdate'
      : never);

type OpenAIConditionRules = {
  reasoningMode: { 'Only standard mode.': 'standard'; 'Only pro mode.': 'pro' };
  reasoningContext: { 'Only auto and current_turn.': 'auto' | 'current_turn' };
  promptCacheRetention: { 'Only 24h retention.': '24h' };
  textVerbosity: { 'Only medium verbosity.': 'medium' };
  include: {
    'message.output_text.logprobs is not supported.': {
      readonly exclude: 'message.output_text.logprobs';
    };
  };
};

type OpenAINarrowedOptionValues<Row> = NarrowByOptionConditions<
  Row,
  OpenAIConditionRules
> & {
  reasoningEffort: RowReasoningEffort<Row>;
  reasoningEffortUpdate: RowReasoningEffort<Row>;
  serviceTier: {
    readonly exclude:
      | (Row extends { readonly flexProcessing: true } ? never : 'flex')
      | (Row extends { readonly priorityProcessing: true }
          ? never
          : 'priority' | 'fast')
      | (Row extends {
          readonly providerOptions: {
            readonly serviceTier: {
              readonly condition:
                | 'ultrafast is not supported.'
                | 'flex and ultrafast are not supported.';
            };
          };
        }
          ? 'ultrafast'
          : never);
  };
};

type OpenAIOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      OpenAIUnsupportedOptionKeys<Row>,
      OpenAINarrowedOptionValues<Row>
    >;

/**
 * Model-aware OpenAI provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type OpenAIModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? OpenAIOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<OpenAIModelDefinitions, MODEL_ID>
      >
    : never;

type OpenAIEmbeddingOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      Row extends {
        readonly capabilities: {
          readonly embedding: { readonly customDimensions: false };
        };
      }
        ? 'dimensions'
        : never
    >;

/** Model-aware OpenAI embedding provider options derived from the model catalog. */
export type OpenAIEmbeddingModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? OpenAIEmbeddingOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<OpenAIEmbeddingModelDefinitions, MODEL_ID>
      >
    : never;

type OpenAIImageCombinedOptions = Omit<
  OpenAIImageModelEditOptions,
  'outputFormat'
> &
  OpenAIImageModelGenerationOptions;

/**
 * Model-aware OpenAI image provider options combining generation and edit
 * options. Animated GIF options (`outputFormat: 'gif'`, `frameCount`,
 * `frameDurationMs`), vector SVG output (`outputFormat: 'svg'`), and
 * `complexity` are suggested only for GPT Image 2.6 models.
 */
export type OpenAIImageModelProviderOptions<MODEL_ID extends string = string> =
  string extends MODEL_ID
    ? ExtensibleProviderOptions<OpenAIImageCombinedOptions>
    : MODEL_ID extends unknown
      ? MODEL_ID extends `gpt-image-2.6${string}`
        ? ExtensibleProviderOptions<OpenAIImageCombinedOptions>
        : MODEL_ID extends OpenAIModelIds['image']
          ? NarrowProviderOptions<
              OpenAIImageCombinedOptions,
              unknown,
              'frameCount' | 'frameDurationMs' | 'complexity' | 'svg',
              { outputFormat: { readonly exclude: 'gif' | 'svg' } }
            >
          : ExtensibleProviderOptions<OpenAIImageCombinedOptions>
      : never;
