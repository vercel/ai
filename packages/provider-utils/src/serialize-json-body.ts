/**
 * Estimated serialized size, in characters, above which `serializeJsonBody`
 * serializes in chunks to UTF-8 bytes instead of calling `JSON.stringify`.
 */
export const LARGE_JSON_BODY_THRESHOLD = 32 * 1024 * 1024;

/**
 * Serializes a JSON request body.
 *
 * Bodies with an estimated size up to the threshold are returned as
 * `JSON.stringify(value)`. Larger bodies are serialized in chunks into a
 * `Uint8Array` that holds the UTF-8 encoding of exactly the text that
 * `JSON.stringify(value)` would return. This avoids a V8 issue where
 * `JSON.stringify` aborts the process on values that contain a very large
 * string (https://github.com/nodejs/node/issues/66489), and it avoids holding
 * the serialized body as a string in addition to its bytes.
 *
 * Above the threshold, property getters are read twice: once to measure the
 * output and once to write it. `toJSON` methods are called once.
 *
 * @param value - The request body.
 * @param options.threshold - Estimated size in characters above which the body
 * is serialized to bytes. Defaults to `LARGE_JSON_BODY_THRESHOLD`.
 */
export function serializeJsonBody(
  value: unknown,
  options?: { threshold?: number },
): string | Uint8Array<ArrayBuffer> {
  const threshold = options?.threshold ?? LARGE_JSON_BODY_THRESHOLD;

  if (!exceedsEstimatedSize(value, threshold)) {
    return JSON.stringify(value);
  }

  return serializeJsonToBytes(value);
}

// Generous per-value and per-key allowance for punctuation, numbers and
// literals. Strings are counted by length; the estimate only needs to be
// close enough to keep giant strings away from `JSON.stringify`.
const VALUE_SIZE = 8;
const KEY_OVERHEAD = 4;
const TYPED_ARRAY_ELEMENT_SIZE = 32;

const nativeDateToJSON = Date.prototype.toJSON;

/**
 * Walks `value` until the estimated serialized size passes `threshold`.
 * Values whose serialization is hard to predict count as large.
 */
function exceedsEstimatedSize(value: unknown, threshold: number): boolean {
  let size = 0;
  const pending: unknown[] = [value];

  while (pending.length > 0) {
    const current = pending.pop();

    if (typeof current === 'string') {
      size += current.length + 2;
    } else if (typeof current === 'function') {
      if (typeof (current as { toJSON?: unknown }).toJSON === 'function') {
        return true;
      }
      size += VALUE_SIZE;
    } else if (typeof current !== 'object' || current === null) {
      size += VALUE_SIZE;
    } else if (typeof (current as { toJSON?: unknown }).toJSON === 'function') {
      if (
        !(current instanceof Date) ||
        (current as Date).toJSON !== nativeDateToJSON
      ) {
        return true;
      }
      size += VALUE_SIZE * 4;
    } else if (ArrayBuffer.isView(current)) {
      size +=
        current instanceof DataView
          ? VALUE_SIZE
          : (current as unknown as ArrayLike<unknown>).length *
            TYPED_ARRAY_ELEMENT_SIZE;
    } else if (Array.isArray(current)) {
      size += 2 + current.length;
      for (let i = current.length - 1; i >= 0; i--) {
        pending.push(current[i]);
      }
    } else {
      size += 2;
      const record = current as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        size += key.length + KEY_OVERHEAD;
        pending.push(record[key]);
      }
    }

    // Cycles also end here: every revisit adds to the size.
    if (size > threshold) {
      return true;
    }
  }

  return false;
}

// Strings are escaped and encoded in slices of this many UTF-16 code units.
const STRING_SLICE_LENGTH = 1024 * 1024;

// Characters that JSON.stringify escapes. Surrogates are included so that
// pairs can be told apart from lone surrogates, which are escaped.
// eslint-disable-next-line no-control-regex
const NEEDS_ESCAPE = /["\\\u0000-\u001f\ud800-\udfff]/;

// Printable ASCII other than `"` and `\`: one byte per code unit, no escaping.
const NON_PLAIN_ASCII = /[^\u0020\u0021\u0023-\u005b\u005d-\u007e]/;

const HEX_DIGITS = '0123456789abcdef';

interface JsonOutput {
  /** Writes text that is known to be ASCII. */
  ascii(text: string): void;
  /** Writes text as is, UTF-8 encoded. */
  raw(text: string): void;
  /** Writes a JSON string literal. */
  string(text: string): void;
}

class ByteLengthCounter implements JsonOutput {
  length = 0;

  ascii(text: string): void {
    this.length += text.length;
  }

  raw(text: string): void {
    this.length += utf8Length(text);
  }

  string(text: string): void {
    this.length += 2;
    forEachSlice(text, slice => {
      this.length += NON_PLAIN_ASCII.test(slice)
        ? escapedUtf8Length(slice)
        : slice.length;
    });
  }
}

class ByteWriter implements JsonOutput {
  private bytes: Uint8Array<ArrayBuffer>;
  private position = 0;
  private readonly encoder = new TextEncoder();

  constructor(capacity: number) {
    this.bytes = new Uint8Array(capacity);
  }

  result(): Uint8Array<ArrayBuffer> {
    return this.position === this.bytes.length
      ? this.bytes
      : this.bytes.slice(0, this.position);
  }

  ascii(text: string): void {
    this.ensureCapacity(text.length);
    for (let i = 0; i < text.length; i++) {
      this.bytes[this.position++] = text.charCodeAt(i);
    }
  }

  raw(text: string): void {
    this.encode(text);
  }

  string(text: string): void {
    this.ascii('"');
    forEachSlice(text, slice => {
      if (NEEDS_ESCAPE.test(slice)) {
        this.escaped(slice);
      } else {
        this.encode(slice);
      }
    });
    this.ascii('"');
  }

  private escaped(text: string): void {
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
        this.encode(text.slice(runStart, i));
      }
      this.ascii(escape);
      runStart = i + 1;
    }

    if (runStart < text.length) {
      this.encode(runStart === 0 ? text : text.slice(runStart));
    }
  }

  // Lone surrogates in `text` are encoded as U+FFFD.
  private encode(text: string): void {
    let remaining = text;
    for (;;) {
      const { read, written } = this.encoder.encodeInto(
        remaining,
        this.bytes.subarray(this.position),
      );
      this.position += written;
      if (read === remaining.length) {
        return;
      }
      remaining = remaining.slice(read);
      // The measured length is exact, so this only runs if a getter returned
      // a different value while writing.
      this.ensureCapacity(remaining.length * 3);
    }
  }

  private ensureCapacity(additional: number): void {
    const required = this.position + additional;
    if (required <= this.bytes.length) {
      return;
    }
    const grown = new Uint8Array(Math.max(required, this.bytes.length * 2));
    grown.set(this.bytes.subarray(0, this.position));
    this.bytes = grown;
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

function escapedUtf8Length(text: string): number {
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x22 || code === 0x5c) {
      length += 2;
    } else if (code < 0x20) {
      length += controlCharacterEscape(code).length;
    } else if (code < 0x80) {
      length += 1;
    } else if (code < 0x800) {
      length += 2;
    } else if (code >= 0xd800 && code <= 0xdfff) {
      if (isSurrogatePair(text, i)) {
        length += 4;
        i++;
      } else {
        length += 6;
      }
    } else {
      length += 3;
    }
  }
  return length;
}

function utf8Length(text: string): number {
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

const isRawJSON: ((value: unknown) => boolean) | undefined = (
  JSON as { isRawJSON?: (value: unknown) => boolean }
).isRawJSON;

/**
 * Serializes `value` exactly as `JSON.stringify(value)` would, as UTF-8 bytes.
 * A first pass measures the output and a second pass writes it, so the result
 * is allocated once at its final size.
 */
function serializeJsonToBytes(value: unknown): Uint8Array<ArrayBuffer> {
  const toJSONResults: unknown[] = [];

  const counter = new ByteLengthCounter();
  if (!new JsonSerializer(counter, toJSONResults, 'record').root(value)) {
    // JSON.stringify returns undefined when the top-level value is skipped,
    // e.g. when a top-level `toJSON` returns undefined.
    return undefined as unknown as Uint8Array<ArrayBuffer>;
  }

  const writer = new ByteWriter(counter.length);
  new JsonSerializer(writer, toJSONResults, 'replay').root(value);
  return writer.result();
}

/**
 * Implements the JSON.stringify serialization algorithm (no replacer, no gap)
 * on top of a `JsonOutput`. `toJSON` results are recorded on the first pass and
 * replayed on the second, so each `toJSON` method is called once.
 */
class JsonSerializer {
  private readonly ancestors: object[] = [];
  private toJSONIndex = 0;

  constructor(
    private readonly output: JsonOutput,
    private readonly toJSONResults: unknown[],
    private readonly toJSONMode: 'record' | 'replay',
  ) {}

  /** Returns false when JSON.stringify would return undefined. */
  root(value: unknown): boolean {
    const resolved = this.resolve('', value);
    if (isSkipped(resolved)) {
      return false;
    }
    this.write(resolved);
    return true;
  }

  /** Applies `toJSON` and unwraps primitive wrapper objects. */
  private resolve(key: string, value: unknown): unknown {
    if (
      (typeof value === 'object' && value !== null) ||
      typeof value === 'function' ||
      typeof value === 'bigint'
    ) {
      const toJSON = (value as { toJSON?: unknown }).toJSON;
      if (typeof toJSON === 'function') {
        if (this.toJSONMode === 'record') {
          value = toJSON.call(value, key);
          this.toJSONResults.push(value);
        } else {
          value = this.toJSONResults[this.toJSONIndex++];
        }
      }
    }

    if (typeof value === 'object' && value !== null) {
      if (value instanceof Number) {
        return Number(value);
      }
      if (value instanceof String) {
        return String(value);
      }
      if (value instanceof Boolean || value instanceof BigInt) {
        return value.valueOf();
      }
    }

    return value;
  }

  /** Writes a resolved value that is not skipped. */
  private write(value: unknown): void {
    switch (typeof value) {
      case 'string':
        this.output.string(value);
        return;
      case 'number':
        this.output.ascii(Number.isFinite(value) ? String(value) : 'null');
        return;
      case 'boolean':
        this.output.ascii(value ? 'true' : 'false');
        return;
      case 'bigint':
        throw new TypeError('Do not know how to serialize a BigInt');
    }

    if (value === null) {
      this.output.ascii('null');
    } else if (isRawJSON?.(value)) {
      this.output.raw((value as { rawJSON: string }).rawJSON);
    } else {
      this.container(value as object);
    }
  }

  private container(value: object): void {
    if (this.ancestors.includes(value)) {
      throw new TypeError('Converting circular structure to JSON');
    }
    this.ancestors.push(value);

    if (Array.isArray(value)) {
      this.output.ascii('[');
      for (let i = 0; i < value.length; i++) {
        if (i > 0) {
          this.output.ascii(',');
        }
        const element = this.resolve(String(i), value[i]);
        if (isSkipped(element)) {
          this.output.ascii('null');
        } else {
          this.write(element);
        }
      }
      this.output.ascii(']');
    } else {
      const record = value as Record<string, unknown>;
      this.output.ascii('{');
      let first = true;
      for (const key of Object.keys(record)) {
        const member = this.resolve(key, record[key]);
        if (isSkipped(member)) {
          continue;
        }
        if (!first) {
          this.output.ascii(',');
        }
        this.output.string(key);
        this.output.ascii(':');
        this.write(member);
        first = false;
      }
      this.output.ascii('}');
    }

    this.ancestors.pop();
  }
}

/** Values that JSON.stringify omits from objects and writes as null in arrays. */
function isSkipped(value: unknown): boolean {
  return (
    value === undefined ||
    typeof value === 'function' ||
    typeof value === 'symbol'
  );
}
