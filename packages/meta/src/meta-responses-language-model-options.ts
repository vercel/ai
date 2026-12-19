import type { OpenAILanguageModelResponsesOptions } from '@ai-sdk/openai';
import type { MetaModelIds } from './meta-model-catalog';

export type MetaResponsesModelId = MetaModelIds['language'] | (string & {});

/**
 * Options for Meta language models on the Responses API, set under
 * `providerOptions.meta`.
 *
 * Meta's Responses API follows the OpenAI Responses API, so these are the
 * OpenAI Responses options that the Meta Model API documents.
 */
export type MetaLanguageModelResponsesOptions = Pick<
  OpenAILanguageModelResponsesOptions,
  | 'instructions'
  | 'maxToolCalls'
  | 'metadata'
  | 'parallelToolCalls'
  | 'previousResponseId'
  | 'promptCacheKey'
  | 'promptCacheRetention'
  | 'reasoningEffort'
  | 'reasoningSummary'
  | 'safetyIdentifier'
  | 'store'
  | 'strictJsonSchema'
  | 'systemMessageMode'
> & {
  /**
   * Additional output to include in the response.
   *
   * `reasoning.encrypted_content` returns the encrypted reasoning of stored
   * responses (`store: true`). Requests with `store: false` include it
   * automatically. Meta rejects it together with `previousResponseId`.
   */
  include?: Array<'reasoning.encrypted_content'>;
};
