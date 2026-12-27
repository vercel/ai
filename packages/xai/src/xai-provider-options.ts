import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type {
  XaiImageModelDefinitions,
  XaiLanguageModelDefinitions,
} from './xai-model-catalog';

type RowReasoningEffort<Row> = Row extends {
  readonly reasoningEfforts: readonly (infer EFFORT extends string)[];
}
  ? [EFFORT] extends [never]
    ? string
    : EFFORT
  : string;

type XaiUnsupportedOptionKeys<Row> =
  | 'reasoningSummary'
  | (Row extends { readonly reasoningEfforts: false | readonly [] }
      ? 'reasoningEffort'
      : never);

type XaiNarrowedOptionValues<Row> = {
  reasoningEffort: RowReasoningEffort<Row>;
  include: Row extends { readonly reasoningSupport: false }
    ? { readonly exclude: 'reasoning.encrypted_content' }
    : string;
};

type XaiOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? NarrowProviderOptions<OPTIONS, unknown, 'reasoningSummary'>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      XaiUnsupportedOptionKeys<Row>,
      XaiNarrowedOptionValues<Row>
    >;

/**
 * Model-aware xAI provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type XaiModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? NarrowProviderOptions<OPTIONS, unknown, 'reasoningSummary'>
  : MODEL_ID extends unknown
    ? XaiOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<XaiLanguageModelDefinitions, MODEL_ID>
      >
    : never;

type XaiImageNarrowedValues<Row> = {
  resolution: Row extends {
    readonly resolutions: readonly (infer RES extends string)[];
  }
    ? RES
    : string;
  quality: Row extends {
    readonly quality: {
      readonly condition: 'Accepts low, medium, and auto; high is rejected. Quality differences were not verified.';
    };
  }
    ? { readonly exclude: 'high' }
    : Row extends {
          readonly quality: {
            readonly condition: 'Accepts low, medium, and high; auto is rejected. Quality differences were not verified.';
          };
        }
      ? { readonly exclude: 'auto' }
      : string;
};

type XaiImageOptionsForRow<OPTIONS, Row> = [Row] extends [never]
  ? ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<OPTIONS, Row, never, XaiImageNarrowedValues<Row>>;

/** Model-aware xAI image provider options derived from the model catalog. */
export type XaiImageModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
> = string extends MODEL_ID
  ? ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? XaiImageOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<XaiImageModelDefinitions, MODEL_ID>
      >
    : never;
