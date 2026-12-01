import { InvalidArgumentError } from '@ai-sdk/provider';

/**
 * Estimated serialized size, in characters, above which `serializeJsonBody`
 * stops using `JSON.stringify`'s default path.
 */
export const LARGE_JSON_BODY_THRESHOLD = 32 * 1024 * 1024;

// Higher thresholds are clamped to this, which is half the string length at
// which V8's fast path aborts.
const MAX_THRESHOLD = 64 * 1024 * 1024;

/**
 * Serializes a JSON request body.
 *
 * Bodies made of plain objects, arrays and primitives with an estimated size up
 * to the threshold are returned as `JSON.stringify(value)`.
 *
 * Other bodies take a safe path that doesn't use V8's `JSON.stringify` fast
 * path, which can abort the process on values that contain a very large string
 * (https://github.com/nodejs/node/issues/66489). That covers bodies over the
 * threshold, and bodies with values the estimate doesn't inspect: accessor
 * properties, `toJSON` methods (including `Date`), objects that aren't plain
 * objects or arrays, and BigInts. The safe path calls `JSON.stringify` with a
 * replacer, so the output follows JSON.stringify exactly. String values of
 * 64 Ki characters or more that the replacer sees are escaped and UTF-8 encoded
 * in slices straight into the result, which is then a `Uint8Array` whose bytes
 * equal `new TextEncoder().encode(JSON.stringify(value))`. Otherwise the
 * result is a string. Keys, `String` objects and raw JSON are never split out.
 *
 * Like `JSON.stringify`, it returns undefined when `value` is undefined, a
 * function or a symbol, or its `toJSON` returns one of those.
 *
 * The estimate reads properties and array elements only after checking that no
 * getter (own or inherited) would run, and runs no `toJSON` methods. With
 * unmodified built-in functions, only proxy traps can run. Without Web Crypto,
 * the safe path returns a string.
 *
 * One exception to exact `JSON.stringify` output: if the body happens to
 * contain the random 128-bit placeholder ID, it is serialized a second time
 * without placeholders, so getters and `toJSON` methods run twice.
 *
 * @param value - The request body.
 * @param options.threshold - Estimated size in characters above which the body
 * takes the safe path. Defaults to `LARGE_JSON_BODY_THRESHOLD`; values above
 * 64 Mi are treated as 64 Mi.
 */
export function serializeJsonBody(
  value: unknown,
  options?: { threshold?: number },
): string | Uint8Array<ArrayBuffer> {
  const threshold = options?.threshold ?? LARGE_JSON_BODY_THRESHOLD;
  if (
    typeof threshold !== 'number' ||
    !Number.isFinite(threshold) ||
    threshold < 0
  ) {
    throw new InvalidArgumentError({
      argument: 'threshold',
      message: 'threshold must be a finite number that is 0 or more.',
    });
  }

  if (!needsSafeSerialization(value, Math.min(threshold, MAX_THRESHOLD))) {
    return JSON.stringify(value);
  }

  return serializeLargeJsonBody(value);
}

// Generous per-value and per-key allowance for punctuation, numbers and
// literals. Strings are counted by length; the estimate only needs to keep
// giant strings away from `JSON.stringify`'s fast path.
const VALUE_SIZE = 8;
const KEY_OVERHEAD = 4;

// Below this depth cycles are left to the size limit; above it, ancestors are
// tracked so that cycles end the walk early.
const ANCESTOR_TRACKING_DEPTH = 64;

/**
 * Walks `value` without running user code. Returns true when the estimated
 * serialized size passes `threshold`, or when serializing it could run user
 * code or isn't plain data.
 */
function needsSafeSerialization(value: unknown, threshold: number): boolean {
  let size = 0;
  // The path from the root to the current container, as parallel stacks.
  const containers = createScratchStack<object>();
  const keyLists = createScratchStack<string[] | undefined>(); // undefined for arrays
  const indices = createScratchStack<number>();
  let depth = 0;
  let ancestors: Set<object> | undefined;

  let current: unknown = value;
  for (;;) {
    if (typeof current === 'string') {
      size += current.length + 2;
    } else if (typeof current === 'bigint') {
      return true;
    } else if (typeof current === 'function') {
      // `in` checks without running getters.
      if ('toJSON' in current) {
        return true;
      }
      size += VALUE_SIZE;
    } else if (typeof current !== 'object' || current === null) {
      size += VALUE_SIZE;
    } else {
      const isArray = Array.isArray(current);
      const prototype = Object.getPrototypeOf(current);
      if (
        (isArray
          ? prototype !== Array.prototype
          : prototype !== Object.prototype && prototype !== null) ||
        'toJSON' in current
      ) {
        return true;
      }

      if (depth >= ANCESTOR_TRACKING_DEPTH) {
        if (ancestors === undefined) {
          ancestors = new Set();
          for (let i = 0; i < depth; i++) {
            ancestors.add(containers[i]);
          }
        }
        if (ancestors.has(current)) {
          return true;
        }
        ancestors.add(current);
      }

      if (isArray) {
        size += 2 + (current as unknown[]).length;
        keyLists[depth] = undefined;
      } else {
        const keys = Object.keys(current);
        size += 2 + keys.length * KEY_OVERHEAD;
        keyLists[depth] = keys;
      }
      containers[depth] = current;
      indices[depth] = 0;
      depth++;
    }

    if (size > threshold) {
      return true;
    }

    // Move to the next value, popping finished containers.
    for (;;) {
      if (depth === 0) {
        return false;
      }
      const top = depth - 1;
      const container = containers[top];
      const keys = keyLists[top];
      const index = indices[top];

      if (keys === undefined) {
        if (index < (container as unknown[]).length) {
          indices[top] = index + 1;
          // Holes read inherited properties, so check the prototype chain too.
          if (hasGetter(container, index)) {
            return true;
          }
          current = (container as unknown[])[index];
          break;
        }
      } else if (index < keys.length) {
        indices[top] = index + 1;
        const key = keys[index];
        size += key.length;
        // Keys are own properties: read the descriptor so that no getter runs.
        const descriptor = Object.getOwnPropertyDescriptor(container, key);
        if (descriptor === undefined) {
          continue;
        }
        if (!('value' in descriptor)) {
          return true;
        }
        current = descriptor.value;
        break;
      }

      depth = top;
      ancestors?.delete(container);
    }
  }
}

type ScratchStack<T> = { [index: number]: T };

// Scratch storage without a prototype, so that writing an index can't reach an
// accessor defined on `Array.prototype`.
function createScratchStack<T>(): ScratchStack<T> {
  return Object.create(null);
}

const lookupGetter = (
  Object.prototype as { __lookupGetter__?: (key: PropertyKey) => unknown }
).__lookupGetter__;

/** Whether reading `object[key]` runs a getter, without running it. */
function hasGetter(object: object, key: string | number): boolean {
  if (lookupGetter !== undefined) {
    return lookupGetter.call(object, key) !== undefined;
  }
  for (
    let current: object | null = object;
    current !== null;
    current = Object.getPrototypeOf(current)
  ) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (descriptor !== undefined) {
      return descriptor.get !== undefined;
    }
  }
  return false;
}

// Strings at least this long are written to the result as bytes instead of
// through JSON.stringify's output.
const LARGE_STRING_LENGTH = 64 * 1024;

// Large strings are escaped and encoded in slices of this many code units.
const STRING_SLICE_LENGTH = 1024 * 1024;

/** A random 128-bit ID, or undefined when Web Crypto is unavailable. */
function generatePlaceholderId(): string | undefined {
  const getRandomValues = globalThis.crypto?.getRandomValues;
  if (typeof getRandomValues !== 'function') {
    return undefined;
  }
  const parts = new Uint32Array(4);
  getRandomValues.call(globalThis.crypto, parts);
  let id = '';
  for (let i = 0; i < parts.length; i++) {
    id += parts[i].toString(36);
  }
  return id;
}

/**
 * Serializes with a replacer, which keeps JSON.stringify on V8's slow path and
 * so preserves its exact semantics. The replacer swaps strings of at least
 * `largeStringLength` characters for placeholders with a random ID, and the
 * result is assembled as bytes with those strings escaped and encoded in place.
 * Without Web Crypto it returns the slow-path string.
 *
 * Exported for tests.
 */
export function serializeLargeJsonBody(
  value: unknown,
  {
    largeStringLength = LARGE_STRING_LENGTH,
    placeholderId = generatePlaceholderId,
  }: {
    largeStringLength?: number;
    placeholderId?: () => string | undefined;
  } = {},
): string | Uint8Array<ArrayBuffer> {
  const id = placeholderId();
  if (id === undefined) {
    return JSON.stringify(value, (_key, item) => item);
  }

  const prefix = `__ai_sdk_large_string_${id}_`;
  const largeStrings = createScratchStack<string>();
  let largeStringCount = 0;

  const text = JSON.stringify(value, (_key, item) => {
    if (typeof item === 'string' && item.length >= largeStringLength) {
      largeStrings[largeStringCount] = item;
      return prefix + largeStringCount++;
    }
    return item;
  });

  if (largeStringCount === 0) {
    return text;
  }

  // Each placeholder is emitted exactly once, so any other occurrence of the
  // random prefix comes from the body itself. Then serialize again without
  // placeholders; that runs getters and `toJSON` methods a second time.
  if (countOccurrences(text, prefix) !== largeStringCount) {
    return JSON.stringify(value, (_key, item) => item);
  }

  // Placeholders appear in the output in the order the replacer produced them.
  // Segment i runs from segmentStarts[i] to segmentEnds[i] and ends with the
  // opening quote of large string i.
  const segmentStarts = new Float64Array(largeStringCount + 1);
  const segmentEnds = new Float64Array(largeStringCount + 1);
  let position = 0;
  for (let i = 0; i < largeStringCount; i++) {
    const placeholder = `"${prefix}${i}"`;
    const start = text.indexOf(placeholder, position);
    if (start === -1) {
      throw new Error('Unexpected JSON output while serializing a large body.');
    }
    segmentStarts[i] = position;
    segmentEnds[i] = start + 1;
    position = start + placeholder.length - 1;
  }
  segmentStarts[largeStringCount] = position;
  segmentEnds[largeStringCount] = text.length;

  let byteLength = 0;
  for (let i = 0; i <= largeStringCount; i++) {
    byteLength += utf8Length(text.slice(segmentStarts[i], segmentEnds[i]));
  }
  for (let i = 0; i < largeStringCount; i++) {
    byteLength += escapedUtf8Length(largeStrings[i]);
  }

  const writer = new ByteWriter(byteLength);
  for (let i = 0; i < largeStringCount; i++) {
    writer.text(text.slice(segmentStarts[i], segmentEnds[i]));
    writer.escapedString(largeStrings[i]);
  }
  writer.text(
    text.slice(segmentStarts[largeStringCount], segmentEnds[largeStringCount]),
  );
  return writer.finish();
}

function countOccurrences(text: string, search: string): number {
  let count = 0;
  for (
    let index = text.indexOf(search);
    index !== -1;
    index = text.indexOf(search, index + search.length)
  ) {
    count++;
  }
  return count;
}

// Characters that JSON.stringify escapes. Surrogates are included so that
// pairs can be told apart from lone surrogates, which are escaped.
// eslint-disable-next-line no-control-regex
const NEEDS_ESCAPE = /["\\\u0000-\u001f\ud800-\udfff]/;

// Printable ASCII other than `"` and `\`: one byte per code unit, no escaping.
const NON_PLAIN_ASCII = /[^\u0020\u0021\u0023-\u005b\u005d-\u007e]/;

const NON_ASCII = /[\u0080-\uffff]/;

const HEX_DIGITS = '0123456789abcdef';

class ByteWriter {
  private readonly bytes: Uint8Array<ArrayBuffer>;
  private position = 0;
  private readonly encoder = new TextEncoder();

  constructor(byteLength: number) {
    this.bytes = new Uint8Array(byteLength);
  }

  finish(): Uint8Array<ArrayBuffer> {
    if (this.position !== this.bytes.length) {
      throw new Error('Unexpected length while serializing a large body.');
    }
    return this.bytes;
  }

  /** Writes text as is, UTF-8 encoded. Lone surrogates become U+FFFD. */
  text(text: string): void {
    const { read, written } = this.encoder.encodeInto(
      text,
      this.bytes.subarray(this.position),
    );
    this.position += written;
    if (read !== text.length) {
      throw new Error('Unexpected length while serializing a large body.');
    }
  }

  /** Writes the contents of a JSON string literal, without the quotes. */
  escapedString(text: string): void {
    forEachSlice(text, slice => {
      if (NEEDS_ESCAPE.test(slice)) {
        this.escapedSlice(slice);
      } else {
        this.text(slice);
      }
    });
  }

  private escapedSlice(text: string): void {
    let runStart = 0;

    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      let escape: string | undefined;

      if (code === 0x22) {
        escape = '\\"';
      } else if (code === 0x5c) {
        escape = '\\\\';
      } else if (code < 0x20) {
        escape = controlCharacterEscape(code);
      } else if (code >= 0xd800 && code <= 0xdfff) {
        if (isSurrogatePair(text, i)) {
          i++;
          continue;
        }
        escape = unicodeEscape(code);
      } else {
        continue;
      }

      if (runStart < i) {
        this.text(text.slice(runStart, i));
      }
      this.text(escape);
      runStart = i + 1;
    }

    if (runStart < text.length) {
      this.text(runStart === 0 ? text : text.slice(runStart));
    }
  }
}

function forEachSlice(text: string, callback: (slice: string) => void): void {
  if (text.length <= STRING_SLICE_LENGTH) {
    callback(text);
    return;
  }

  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + STRING_SLICE_LENGTH, text.length);
    // Keep surrogate pairs in one slice.
    if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) {
      end++;
    }
    callback(text.slice(start, end));
    start = end;
  }
}

/** UTF-8 length of `text` as TextEncoder encodes it. */
function utf8Length(text: string): number {
  if (!NON_ASCII.test(text)) {
    return text.length;
  }
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      length += 1;
    } else if (code < 0x800) {
      length += 2;
    } else if (isSurrogatePair(text, i)) {
      length += 4;
      i++;
    } else {
      // Includes lone surrogates, which TextEncoder writes as U+FFFD.
      length += 3;
    }
  }
  return length;
}

/** UTF-8 length of the contents of the JSON string literal for `text`. */
function escapedUtf8Length(text: string): number {
  let length = 0;
  forEachSlice(text, slice => {
    if (!NON_PLAIN_ASCII.test(slice)) {
      length += slice.length;
      return;
    }
    for (let i = 0; i < slice.length; i++) {
      const code = slice.charCodeAt(i);
      if (code === 0x22 || code === 0x5c) {
        length += 2;
      } else if (code < 0x20) {
        length += controlCharacterEscape(code).length;
      } else if (code < 0x80) {
        length += 1;
      } else if (code < 0x800) {
        length += 2;
      } else if (code >= 0xd800 && code <= 0xdfff) {
        if (isSurrogatePair(slice, i)) {
          length += 4;
          i++;
        } else {
          length += 6;
        }
      } else {
        length += 3;
      }
    }
  });
  return length;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isSurrogatePair(text: string, index: number): boolean {
  if (!isHighSurrogate(text.charCodeAt(index)) || index + 1 >= text.length) {
    return false;
  }
  const next = text.charCodeAt(index + 1);
  return next >= 0xdc00 && next <= 0xdfff;
}

function controlCharacterEscape(code: number): string {
  switch (code) {
    case 0x08:
      return '\\b';
    case 0x09:
      return '\\t';
    case 0x0a:
      return '\\n';
    case 0x0c:
      return '\\f';
    case 0x0d:
      return '\\r';
    default:
      return unicodeEscape(code);
  }
}

function unicodeEscape(code: number): string {
  return (
    '\\u' +
    HEX_DIGITS[(code >> 12) & 0xf] +
    HEX_DIGITS[(code >> 8) & 0xf] +
    HEX_DIGITS[(code >> 4) & 0xf] +
    HEX_DIGITS[code & 0xf]
  );
}
