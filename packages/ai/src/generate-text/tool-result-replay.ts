import type { ToolSet } from '@ai-sdk/provider-utils';
import { getUIMessageSnapshot } from '../ui-message-stream/ui-message-snapshot';
import type { UIMessage } from '../ui/ui-messages';
import type { EnrichedStreamPart } from './stream-text';

type TextPrefix = { text: string };

type StoredText = {
  index: number;
  prefix: TextPrefix;
  length: number;
};

// A streamText result can be read repeatedly. Its unconsumed tee branch
// otherwise retains every prefix of the subagent's text after serialization.
export function createToolResultReplay<
  TOOLS extends ToolSet,
  PARTIAL_OUTPUT,
>() {
  const prefixes = new WeakMap<object, TextPrefix>();

  return (
    chunk: EnrichedStreamPart<TOOLS, PARTIAL_OUTPUT>,
  ): EnrichedStreamPart<TOOLS, PARTIAL_OUTPUT> => {
    const { part } = chunk;
    if (part.type !== 'tool-result' || !part.preliminary) return chunk;
    const snapshot = getUIMessageSnapshot(part.output);
    if (snapshot == null) return chunk;

    const { message } = snapshot;
    if (!Array.isArray(message.parts)) return chunk;
    const parts = message.parts.slice();
    const texts: StoredText[] = [];
    for (const { index, text, source, seeded } of snapshot.texts) {
      const item = parts[index];
      // A tool may edit, reorder or replace parts before yielding a snapshot.
      if (
        (item?.type !== 'text' && item?.type !== 'reasoning') ||
        item.text !== text
      ) {
        continue;
      }

      let prefix = prefixes.get(source);
      // Only a caller-supplied initial message can be mutated outside of the
      // reader. Don't scan growing strings on every ordinary delta.
      if (prefix == null || (seeded && !text.startsWith(prefix.text))) {
        prefix = { text };
        prefixes.set(source, prefix);
      } else if (text.length > prefix.text.length) {
        prefix.text = text;
      }
      texts.push({ index, prefix, length: text.length });
      parts[index] = { ...item, text: '' };
    }
    if (texts.length === 0) return chunk;

    const stored = { ...part, output: { ...message, parts } };
    return {
      get part() {
        return { ...stored, output: restoreMessage(stored.output, texts) };
      },
      partialOutput: chunk.partialOutput,
    };
  };
}

function restoreMessage(message: UIMessage, texts: StoredText[]): UIMessage {
  const parts = message.parts.slice();
  for (const { index, prefix, length } of texts) {
    const part = parts[index];
    if (part.type === 'text' || part.type === 'reasoning') {
      parts[index] = { ...part, text: prefix.text.slice(0, length) };
    }
  }
  return { ...message, parts };
}
