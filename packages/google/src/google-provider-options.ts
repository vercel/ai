import type {
  NarrowByOptionConditions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { GoogleModelDefinitions } from './google-model-catalog';

type GoogleApi = 'gemini' | 'vertex';

type GoogleLanguageRow<MODEL_ID extends string> =
  ResolveCatalogModelRow<GoogleModelDefinitions, MODEL_ID> extends {
    readonly language: infer ROW;
  }
    ? ROW
    : never;

type GoogleApiUnsupportedKeys<API extends GoogleApi> = API extends 'gemini'
  ?
      | 'labels'
      | 'sharedRequestType'
      | 'requestType'
      | 'streamFunctionCallArguments'
  : 'serviceTier';

type GoogleUnsupportedOptionKeys<Row, API extends GoogleApi> =
  | GoogleApiUnsupportedKeys<API>
  | (Row extends { readonly reasoning: false } ? 'thinkingConfig' : never)
  | (API extends 'gemini'
      ? Row extends {
          readonly providerOptions: {
            readonly audioTimestamp: {
              readonly condition: 'Only supported on the Vertex AI API.';
            };
          };
        }
        ? 'audioTimestamp'
        : never
      : never);

type GoogleConditionRules = {
  responseModalities: {
    'Only TEXT output is supported.': 'TEXT';
    'Supports TEXT, IMAGE, or TEXT and IMAGE together. AUDIO output is not supported.':
      | 'TEXT'
      | 'IMAGE';
    'Supports IMAGE or TEXT and IMAGE together. TEXT-only output was not confirmed; AUDIO output is not supported.':
      | 'TEXT'
      | 'IMAGE';
  };
};

type RowThinkingLevel<Row> = Row extends {
  readonly thinkingLevels: readonly (infer LEVEL extends string)[];
}
  ? LEVEL
  : string;

type GoogleNarrowedOptionValues<Row> = NarrowByOptionConditions<
  Row,
  GoogleConditionRules
> & {
  thinkingLevel: RowThinkingLevel<Row>;
};

type GoogleOptionsForRow<OPTIONS, Row, API extends GoogleApi> = [Row] extends [
  never,
]
  ? NarrowProviderOptions<OPTIONS, unknown, GoogleApiUnsupportedKeys<API>>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      GoogleUnsupportedOptionKeys<Row, API>,
      GoogleNarrowedOptionValues<Row>
    >;

/**
 * Model-aware Google provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type GoogleModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
  API extends GoogleApi = 'gemini',
> = string extends MODEL_ID
  ? NarrowProviderOptions<OPTIONS, unknown, GoogleApiUnsupportedKeys<API>>
  : MODEL_ID extends unknown
    ? GoogleOptionsForRow<OPTIONS, GoogleLanguageRow<MODEL_ID>, API>
    : never;
