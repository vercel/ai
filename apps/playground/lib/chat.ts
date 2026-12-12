import type { UIMessage } from 'ai';

export interface ChatMetadata {
  /** ID of the model that wrote the reply, such as `openai/gpt-5`. */
  model?: string;

  /** What the team was charged for the reply, in US dollars. */
  cost?: number;
}

export type ChatMessage = UIMessage<ChatMetadata>;
