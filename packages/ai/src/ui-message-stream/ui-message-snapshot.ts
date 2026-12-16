import type { UIMessage } from '../ui/ui-messages';

type SnapshotText = {
  index: number;
  text: string;
  source: object;
  seeded: boolean;
};

// Only SDK-created messages have replay metadata. An arbitrary tool result
// might have a parts property or its own serialization behavior.
const snapshots = new WeakMap<
  object,
  { message: UIMessage; texts: SnapshotText[] }
>();

export function getUIMessageSnapshot(value: unknown) {
  return typeof value === 'object' && value != null
    ? snapshots.get(value)
    : undefined;
}

// processUIMessageStream appends to a text/reasoning part and creates a new
// part on reset. Use an opaque key per part so old snapshots don't keep the
// live part (including its future text and metadata) alive.
const textSources = new WeakMap<object, object>();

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
      let source = textSources.get(part);
      if (source == null) {
        source = {};
        textSources.set(part, source);
      }
      texts.push({ index, text: part.text, source, seeded });
    }
  });
  if (texts.length > 0) snapshots.set(snapshot, { message: snapshot, texts });
  return snapshot;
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
  const textByPartIndex = new Map<number, string>();
  const messageWithoutText = {
    ...message,
    parts: message.parts.map((part, index) => {
      if (part.type === 'text' || part.type === 'reasoning') {
        textByPartIndex.set(index, part.text);
        return { ...part, text: '' };
      }

      return part;
    }),
  };

  const snapshot = structuredClone(messageWithoutText);

  for (const [index, text] of textByPartIndex) {
    const part = snapshot.parts[index];

    if (part.type === 'text' || part.type === 'reasoning') {
      part.text = text;
    }
  }

  return snapshot;
}
