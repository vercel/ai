import type { OpenResponsesLanguageModelOptions } from '@ai-sdk/open-responses';
import type { MetaModelIds } from './meta-model-catalog';

export type MetaResponsesModelId = MetaModelIds['language'] | (string & {});

/**
 * Options for Meta language models on the Responses API, set under
 * `providerOptions.meta`.
 */
export type MetaLanguageModelResponsesOptions = Pick<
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
> & {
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
