import { InvalidArgumentError } from '@ai-sdk/provider';
import { createIdGenerator } from './generate-id';

/**
 * Estimated serialized size, in characters, above which `serializeJsonBody`
 * stops using `JSON.stringify`'s default path.
 */
export const LARGE_JSON_BODY_THRESHOLD = 32 * 1024 * 1024;

/**
 * Serializes a JSON request body.
 *
 * Bodies with an estimated size up to the threshold are returned as
 * `JSON.stringify(value)`. Larger bodies are serialized without the V8 fast
 * path, which can abort the process on values that contain a very large string
 * (https://github.com/nodejs/node/issues/66489). When they contain strings of
 * 64 Ki characters or more, those strings are escaped and UTF-8 encoded in
 * slices straight into the result, which is then a `Uint8Array`. Its bytes
 * equal `new TextEncoder().encode(JSON.stringify(value))`.
 *
 * Like `JSON.stringify`, it returns undefined when `value` is undefined, a
 * function or a symbol, or its `toJSON` returns one of those.
 *
 * The size estimate reads object properties through their descriptors and does
 * not run getters or `toJSON`. Values with accessor properties, a `toJSON`
 * other than `Date`'s, BigInts, or deep nesting count as large. Array elements
 * are read directly, and proxy traps can run during the estimate.
 *
 * @param value - The request body.
 * @param options.threshold - Estimated size in characters above which the body
 * is serialized without the fast path. Defaults to `LARGE_JSON_BODY_THRESHOLD`.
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

  if (!exceedsEstimatedSize(value, threshold)) {
    return JSON.stringify(value);
  }

  return serializeLargeJsonBody(value);
}

// Generous per-value and per-key allowance for punctuation, numbers and
// literals. Strings are counted by length; the estimate only needs to keep
// giant strings away from `JSON.stringify`'s fast path.
const VALUE_SIZE = 8;
const KEY_OVERHEAD = 4;
const TYPED_ARRAY_ELEMENT_SIZE = 32;

// Deeper values, including cycles, count as large.
const MAX_ESTIMATE_DEPTH = 256;

const nativeDateToJSON = Date.prototype.toJSON;
const nativeDateToISOString = Date.prototype.toISOString;

/**
 * Walks `value` until the estimated serialized size passes `threshold`.
 * Returns true when it does, or when serializing could run user code.
 */
function exceedsEstimatedSize(value: unknown, threshold: number): boolean {
  let size = 0;

  function visit(current: unknown, depth: number): boolean {
    if (typeof current === 'string') {
      size += current.length + 2;
      return size > threshold;
    }
    if (typeof current === 'bigint') {
      return true;
    }
    if (typeof current === 'function') {
      if (typeof (current as { toJSON?: unknown }).toJSON === 'function') {
        return true;
      }
      size += VALUE_SIZE;
      return size > threshold;
    }
    if (typeof current !== 'object' || current === null) {
      size += VALUE_SIZE;
      return size > threshold;
    }
    if (typeof (current as { toJSON?: unknown }).toJSON === 'function') {
      if (
        !(current instanceof Date) ||
        current.toJSON !== nativeDateToJSON ||
        current.toISOString !== nativeDateToISOString
      ) {
        return true;
      }
      size += VALUE_SIZE * 4;
      return size > threshold;
    }
    if (ArrayBuffer.isView(current)) {
      size +=
        current instanceof DataView
          ? VALUE_SIZE
          : (current as unknown as ArrayLike<unknown>).length *
            TYPED_ARRAY_ELEMENT_SIZE;
      return size > threshold;
    }
    if (depth >= MAX_ESTIMATE_DEPTH) {
      return true;
    }

    if (Array.isArray(current)) {
      size += 2 + current.length;
      if (size > threshold) {
        return true;
      }
      // Array elements are read directly; accessors on array indices are not
      // detected.
      for (let i = 0; i < current.length; i++) {
        if (visit(current[i], depth + 1)) {
          return true;
        }
      }
      return false;
    }

    const keys = Object.keys(current);
    size += 2 + keys.length * KEY_OVERHEAD;
    if (size > threshold) {
      return true;
    }
    for (const key of keys) {
      size += key.length;
      // Read descriptors instead of values so that no getter runs.
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor === undefined) {
        continue;
      }
      if (!('value' in descriptor)) {
        return true;
      }
      if (visit(descriptor.value, depth + 1)) {
        return true;
      }
    }
    return false;
  }

  return visit(value, 0);
}

// Strings at least this long are written to the result as bytes instead of
// through JSON.stringify's output.
const LARGE_STRING_LENGTH = 64 * 1024;

// Large strings are escaped and encoded in slices of this many code units.
const STRING_SLICE_LENGTH = 1024 * 1024;

const generatePlaceholderId = createIdGenerator({ size: 24 });

/**
 * Serializes with a replacer, which keeps JSON.stringify on V8's slow path and
 * so preserves its exact semantics. The replacer swaps strings of at least
 * `largeStringLength` characters for unique placeholders, and the result is
 * assembled as bytes with those strings escaped and encoded in place.
 *
 * Exported for tests.
 */
export function serializeLargeJsonBody(
  value: unknown,
  { largeStringLength = LARGE_STRING_LENGTH } = {},
): string | Uint8Array<ArrayBuffer> {
  const largeStrings: string[] = [];
  const prefix = `__ai_sdk_large_string_${generatePlaceholderId()}_`;

  const text = JSON.stringify(value, (_key, item) => {
    if (typeof item === 'string' && item.length >= largeStringLength) {
      largeStrings.push(item);
      return prefix + (largeStrings.length - 1);
    }
    return item;
  });

  if (largeStrings.length === 0) {
    return text;
  }

  // Placeholders appear in the output in the order the replacer produced them.
  // Each segment ends with the opening quote of the next large string.
  const segments: string[] = [];
  let position = 0;
  for (let i = 0; i < largeStrings.length; i++) {
    const placeholder = `"${prefix}${i}"`;
    const start = text.indexOf(placeholder, position);
    if (start === -1) {
      throw new Error('Unexpected JSON output while serializing a large body.');
    }
    segments.push(text.slice(position, start + 1));
    position = start + placeholder.length - 1;
  }
  segments.push(text.slice(position));

  let byteLength = 0;
  for (const segment of segments) {
    byteLength += utf8Length(segment);
  }
  for (const largeString of largeStrings) {
    byteLength += escapedUtf8Length(largeString);
  }

  const writer = new ByteWriter(byteLength);
  for (let i = 0; i < largeStrings.length; i++) {
    writer.text(segments[i]);
    writer.escapedString(largeStrings[i]);
  }
  writer.text(segments[segments.length - 1]);
  return writer.finish();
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
