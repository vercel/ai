import type {
  ExtensibleProviderOptions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type { MistralLanguageModelDefinitions } from './mistral-model-catalog';

type MistralEndpoint = 'chat' | 'conversation';

type ChatOnlyOptionKeys =
  | 'safePrompt'
  | 'documentImageLimit'
  | 'documentPageLimit'
  | 'parallelToolCalls'
  | 'promptCacheKey';

type EndpointUnsupportedKeys<ENDPOINT extends MistralEndpoint> =
  ENDPOINT extends 'conversation' ? ChatOnlyOptionKeys : never;

type RowEfforts<
  Row,
  ENDPOINT extends MistralEndpoint,
> = ENDPOINT extends 'conversation'
  ? Row extends {
      readonly conversationReasoningEfforts: readonly (infer EFFORT extends
        string)[];
    }
    ? EFFORT
    : never
  : Row extends {
        readonly reasoningEfforts: readonly (infer EFFORT extends string)[];
      }
    ? EFFORT
    : never;

type MistralUnsupportedOptionKeys<Row, ENDPOINT extends MistralEndpoint> =
  | EndpointUnsupportedKeys<ENDPOINT>
  | ([RowEfforts<Row, ENDPOINT>] extends [never] ? 'reasoningEffort' : never);

type MistralNarrowedOptionValues<Row, ENDPOINT extends MistralEndpoint> = {
  reasoningEffort: [RowEfforts<Row, ENDPOINT>] extends [never]
    ? string
    : RowEfforts<Row, ENDPOINT>;
};

type MistralOptionsForRow<OPTIONS, Row, ENDPOINT extends MistralEndpoint> = [
  Row,
] extends [never]
  ? ENDPOINT extends 'conversation'
    ? NarrowProviderOptions<OPTIONS, unknown, ChatOnlyOptionKeys>
    : ExtensibleProviderOptions<OPTIONS>
  : NarrowProviderOptions<
      OPTIONS,
      Row,
      MistralUnsupportedOptionKeys<Row, ENDPOINT>,
      MistralNarrowedOptionValues<Row, ENDPOINT>
    >;

/**
 * Model-aware Mistral provider options derived from the model catalog.
 * Unsupported options and values are hidden from autocomplete while preserving
 * backwards compatibility with existing callers.
 */
export type MistralModelProviderOptions<
  OPTIONS,
  MODEL_ID extends string = string,
  ENDPOINT extends MistralEndpoint = 'chat',
> = string extends MODEL_ID
  ? ENDPOINT extends 'conversation'
    ? NarrowProviderOptions<OPTIONS, unknown, ChatOnlyOptionKeys>
    : ExtensibleProviderOptions<OPTIONS>
  : MODEL_ID extends unknown
    ? MistralOptionsForRow<
        OPTIONS,
        ResolveCatalogModelRow<MistralLanguageModelDefinitions, MODEL_ID>,
        ENDPOINT
      >
    : never;
