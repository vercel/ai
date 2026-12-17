import type { UIMessage } from '../ui/ui-messages';
import { replaySources } from '../util/replay-snapshot';

type TextPrefix = { text: string };

type StoredText = {
  index: number;
  prefix: TextPrefix;
  length: number;
  next: StoredText | undefined;
};

type SnapshotText = {
  index: number;
  text: string;
  prefixes: WeakMap<object, TextPrefix>;
  seeded: boolean;
};

// Live part → replay buffer → longest text captured in that buffer.
// Keeping an early snapshot must not keep the live part or later text alive.
const textSources = new WeakMap<object, WeakMap<object, TextPrefix>>();

export function createUIMessageSnapshot<UI_MESSAGE extends UIMessage>(
  message: UI_MESSAGE,
  seeded: boolean,
): UI_MESSAGE {
  const snapshot = cloneMessage(message);
  const texts: SnapshotText[] = [];
  message.parts.forEach((part, index) => {
    if (
      (part.type === 'text' || part.type === 'reasoning') &&
      part.state === 'streaming'
    ) {
      let prefixes = textSources.get(part);
      if (prefixes == null) {
        prefixes = new WeakMap();
        textSources.set(part, prefixes);
      }
      texts.push({ index, text: part.text, prefixes, seeded });
    }
  });
  if (texts.length > 0) {
    replaySources.set(snapshot, new UIMessageSource(snapshot, texts));
  }
  return snapshot;
}

class UIMessageSource {
  constructor(
    private readonly message: UIMessage,
    private readonly texts: SnapshotText[],
  ) {}

  capture(scope: object) {
    const { message } = this;
    if (!Array.isArray(message.parts)) return;
    const parts = message.parts.slice();
    // Most messages have one streaming part. Only allocate a record per prefix.
    let texts: StoredText | undefined;
    for (const { index, text, prefixes, seeded } of this.texts) {
      const item = parts[index];
      // A tool may edit, reorder or replace parts before yielding a snapshot.
      if (
        (item?.type !== 'text' && item?.type !== 'reasoning') ||
        item.text !== text
      ) {
        continue;
      }

      let prefix = prefixes.get(scope);
      // Only a caller-supplied initial message can be mutated outside of the
      // reader. Don't scan growing strings on every ordinary delta.
      if (prefix == null || (seeded && !text.startsWith(prefix.text))) {
        prefix = { text };
        prefixes.set(scope, prefix);
      } else if (text.length > prefix.text.length) {
        prefix.text = text;
      }
      texts = { index, prefix, length: text.length, next: texts };
      parts[index] = { ...item, text: '' };
    }
    return texts && new StoredUIMessage({ ...message, parts }, texts);
  }
}

class StoredUIMessage {
  constructor(
    private readonly message: UIMessage,
    private readonly texts: StoredText,
  ) {}

  restore(): UIMessage {
    const parts = this.message.parts.slice();
    for (
      let text: StoredText | undefined = this.texts;
      text;
      text = text.next
    ) {
      const { index, prefix, length } = text;
      const part = parts[index];
      if (part.type === 'text' || part.type === 'reasoning') {
        parts[index] = { ...part, text: prefix.text.slice(0, length) };
      }
    }
    return { ...this.message, parts };
  }
}

// Native structured cloning also copies strings. For plain data (in particular
// large tool results) clone only the mutable containers, preserving aliases,
// cycles, sparse arrays and custom enumerable array properties.
function clonePlainData(value: unknown, seen: Map<object, unknown>): unknown {
  if (typeof value === 'function' || typeof value === 'symbol')
    return unsupported;
  if (value == null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);

  const array = Array.isArray(value);
  if (!array && Object.getPrototypeOf(value) !== Object.prototype)
    return unsupported;

  // Step markers and many tool results have a single field. Give the copy
  // its own slot up front, including for keys inherited from Object.prototype.
  const keys = Object.keys(value);
  const singleKey = !array && keys.length === 1;
  const copy = array
    ? new Array(value.length)
    : singleKey
      ? { [keys[0]]: undefined }
      : {};
  seen.set(value, copy);

  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property || !('value' in property)) return unsupported;
    const child = clonePlainData(property.value, seen);
    if (child === unsupported) return unsupported;
    // Only assign directly if we already created an own slot or the key
    // is absent. An inherited setter must never intercept the assignment.
    if (singleKey || !(key in copy)) {
      (copy as Record<string, unknown>)[key] = child;
      continue;
    }
    Object.defineProperty(copy, key, {
      value: child,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return copy;
}

const unsupported = Symbol('unsupported');

function cloneMessage<UI_MESSAGE extends UIMessage>(
  message: UI_MESSAGE,
): UI_MESSAGE {
  const copy = clonePlainData(message, new Map());
  if (copy !== unsupported) return copy as UI_MESSAGE;

  // For non-plain data use native clone semantics for the entire graph, but
  // still keep accumulated text and reasoning out of structuredClone.
  const texts: string[] = [];
  const snapshot = structuredClone({
    ...message,
    parts: message.parts.map((part, index) => {
      if (part.type !== 'text' && part.type !== 'reasoning') return part;
      texts[index] = part.text;
      return { ...part, text: '' };
    }),
  });
  snapshot.parts.forEach((part, index) => {
    if (part.type === 'text' || part.type === 'reasoning') {
      part.text = texts[index];
    }
  });
  return snapshot;
}
