import type { OpenResponsesLanguageModelOptions } from '@ai-sdk/open-responses';
import type { MetaModelIds } from './meta-model-catalog';

export type MetaResponsesModelId = MetaModelIds['language'] | (string & {});

type OpenResponsesPickedMetaOptions = Pick<
  OpenResponsesLanguageModelOptions,
  | 'maxToolCalls'
  | 'metadata'
  | 'parallelToolCalls'
  | 'previousResponseId'
  | 'promptCacheKey'
  | 'reasoningEffort'
  | 'reasoningSummary'
  | 'safetyIdentifier'
  | 'store'
  | 'strictJsonSchema'
  | 'systemMessageMode'
>;

/**
 * Options for Meta language models on the Responses API, set under
 * `providerOptions.meta`.
 *
 * Nullable values are accepted for backwards compatibility with earlier
 * releases where these types were picked from `@ai-sdk/openai` (where `null`
 * was allowed across options). Only `reasoningSummary: null` is semantically
 * distinct (it disables reasoning summaries); other `null` values are treated
 * as omitted.
 *
 * TODO: switch non-`reasoningSummary` options to optional-only in the next major version.
 */
export type MetaLanguageModelResponsesOptions = {
  [K in keyof OpenResponsesPickedMetaOptions]?:
    | OpenResponsesPickedMetaOptions[K]
    | null;
} & {
  /**
   * Developer-level instructions for the request.
   */
  instructions?: string | null;

  /**
   * The prompt cache retention policy.
   */
  promptCacheRetention?: 'in_memory' | '24h' | null;

  /**
   * Additional output to include in the response.
   *
   * `reasoning.encrypted_content` returns the encrypted reasoning of stored
   * responses (`store: true`). Requests with `store: false` include it
   * automatically. Meta rejects it together with `previousResponseId`.
   */
  include?: Array<'reasoning.encrypted_content'> | null;
};
