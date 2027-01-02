import type { OpenAICompatibleLanguageModelChatOptions } from '@ai-sdk/openai-compatible';

// Models: https://docs.subq.ai/endpoints/chat-completions-api/
export type SubquadraticChatModelId =
  | 'subq-savant-1.4'
  | 'subq-savant-latest'
  | (string & {});

/**
 * SubQ accepts the OpenAI-compatible chat options. Other keys under
 * `providerOptions.subquadratic` are forwarded to the request body unchanged.
 */
export type SubquadraticLanguageModelChatOptions =
  OpenAICompatibleLanguageModelChatOptions;
