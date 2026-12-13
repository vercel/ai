import type { OpenAICompatibleLanguageModelChatOptions } from '@ai-sdk/openai-compatible';
import type { SubquadraticModelIds } from './subquadratic-model-catalog';

// Models: https://docs.subq.ai/endpoints/chat-completions-api/
export type SubquadraticChatModelId =
  | SubquadraticModelIds['language']
  | (string & {});

/**
 * SubQ accepts the OpenAI-compatible chat options. Other keys under
 * `providerOptions.subquadratic` are forwarded to the request body unchanged.
 */
export type SubquadraticLanguageModelChatOptions =
  OpenAICompatibleLanguageModelChatOptions;
