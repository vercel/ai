import { extractHarnessPromptContent } from '@ai-sdk/harness/utils';
import type { UserModelMessage } from '@ai-sdk/provider-utils';

/**
 * One item of a Codex turn's input.
 */
export type CodexUserInput =
  | {
      /**
       * Text input.
       */
      type: 'text';

      /**
       * Text of the input.
       */
      text: string;

      /**
       * Rich elements within the text, which the adapter does not use.
       */
      text_elements: [];
    }
  | {
      /**
       * Image input.
       */
      type: 'image';

      /**
       * Data URL of the image.
       */
      url: string;
    };

/**
 * Converts user messages to the input of a Codex turn: their text and images,
 * with the messages separated by blank lines.
 */
export function toCodexInput(options: {
  messages: ReadonlyArray<UserModelMessage>;
}): CodexUserInput[] {
  return options.messages.flatMap((message, index) => {
    const content = extractHarnessPromptContent({ prompt: message });
    const parts =
      typeof content === 'string'
        ? [{ type: 'text' as const, text: content }]
        : content;
    const input = parts.map(
      (part): CodexUserInput =>
        part.type === 'text'
          ? { type: 'text', text: part.text, text_elements: [] }
          : {
              type: 'image',
              url: `data:${part.mediaType};base64,${part.data}`,
            },
    );
    return index === 0 ? input : [toCodexText('\n\n'), ...input];
  });
}

/**
 * Returns a text input item.
 */
export function toCodexText(text: string): CodexUserInput {
  return { type: 'text', text, text_elements: [] };
}
