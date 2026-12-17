import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import type { ModelMessage } from 'ai';

/**
 * Lazily creates one conversation snapshot for a batch of tool calls. Create a
 * new getter for every step: the iterator can mutate its message array in place.
 */
export function createToolCallbackMessages(messages: LanguageModelV4Prompt) {
  let snapshot: ModelMessage[] | undefined;
  return (): ModelMessage[] => {
    if (snapshot == null) {
      // Exclude the system prompt and the current assistant tool-call message,
      // as in generateText and streamText, without an intermediate array copy.
      const end =
        messages.at(-1)?.role === 'assistant'
          ? messages.length - 1
          : messages.length;
      snapshot = messages.filter(
        (message, index) => index < end && message.role !== 'system',
      );
      // Protect the shared array without freezing caller-owned messages.
      Object.freeze(snapshot);
    }
    return snapshot;
  };
}
