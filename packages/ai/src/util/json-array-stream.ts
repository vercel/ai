import type { JSONObject, JSONValue } from '@ai-sdk/provider';
import { safeParseJSON } from '@ai-sdk/provider-utils';
import type { Output } from '../generate-text/output';
import { parsePartialJson } from './parse-partial-json';

// Keep the standard partial parser as the fallback. Its identity also lets
// streamText recognize the built-in outputs without relying on their names.
export async function parseJsonPartialOutput<PARTIAL>({
  text,
}: {
  text: string;
}) {
  const { value } = await parsePartialJson(text);
  return value === undefined ? undefined : { partial: value as PARTIAL };
}

function copyJson(value: JSONValue): JSONValue {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyJson);
  const copy = { ...value } as JSONObject;
  for (const key of Object.keys(copy)) {
    const child = copy[key];
    if (child !== undefined) copy[key] = copyJson(child);
  }
  return copy;
}

// Specialize small flat records once per stream. Walking the key list on
// every copy is costly when a reader requests all n(n+1)/2 records.
function createRecordCopier([a, b, c, d, e]: string[]) {
  function Row(this: JSONObject, record: JSONObject) {
    this[a] = record[a];
    if (b === undefined) return;
    this[b] = record[b];
    if (c === undefined) return;
    this[c] = record[c];
    if (d === undefined) return;
    this[d] = record[d];
    if (e === undefined) return;
    this[e] = record[e];
  }
  // Match the prototype of ordinary JSON objects.
  Row.prototype = Object.prototype;
  const Copy = Row as unknown as new (record: JSONObject) => JSONObject;
  return (values: readonly JSONObject[], length: number) => {
    const result = new Array<JSONValue>(length);
    for (let i = 0; i < length; i++) result[i] = new Copy(values[i]);
    return result;
  };
}

function flatRecordKeys(value: JSONValue) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return;
  const keys = Object.keys(value);
  if (keys.length === 0 || keys.length > 5) return;
  for (const key of keys) {
    const field = (value as JSONObject)[key];
    if (
      key in Object.prototype ||
      (field !== null && typeof field === 'object')
    )
      return;
  }
  return keys;
}

class JsonElements {
  private readonly values: JSONValue[] = [];
  private keys?: string[];
  private copyRecords?: ReturnType<typeof createRecordCopier>;

  get length() {
    return this.values.length;
  }

  append(value: JSONValue) {
    if (this.length === 0) {
      this.keys = flatRecordKeys(value);
    } else if (this.keys) {
      const previous = this.keys;
      const keys = flatRecordKeys(value);
      if (
        keys?.length !== previous.length ||
        keys.some((key, i) => key !== previous[i])
      ) {
        this.keys = undefined;
      }
    }
    this.values.push(value);
  }

  copy(length: number) {
    if (this.keys) {
      this.copyRecords ??= createRecordCopier(this.keys);
      return this.copyRecords(this.values as JSONObject[], length);
    }
    const result = new Array<JSONValue>(length);
    for (let i = 0; i < length; i++) result[i] = copyJson(this.values[i]);
    return result;
  }
}

// Only the open element can change. Completed elements remain private, so a
// consumer can edit even a nested value without changing any other snapshot.
export class JsonArraySnapshot {
  private readonly length: number;

  constructor(
    private readonly elements: JsonElements,
    private readonly key: string | undefined,
    private readonly pending: JSONValue | undefined,
  ) {
    this.length = elements.length;
  }

  get partial(): JSONValue {
    const values = this.elements.copy(this.length);
    if (this.pending !== undefined) values.push(copyJson(this.pending));
    return this.key === undefined ? values : { [this.key]: values };
  }
}

/**
 * Recognize a top-level array or an object starting with an array property.
 * Scan only new text for element boundaries. Use the normal partial JSON
 * repair on the unfinished element, in array context, so incomplete strings,
 * numbers and nested objects are still visible as they arrive.
 */
export function createJsonArrayStreamParser(output: Output) {
  if (output.parsePartialOutput !== parseJsonPartialOutput) return;

  const elements = new JsonElements();
  let key: string | undefined;
  let phase: 'prefix' | 'array' | 'suffix' | 'done' = 'prefix';
  let tail = '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  let awaitingDelimiter = false;
  let lastValue: JSONValue | undefined;
  let previousLength: number | undefined;
  let previousLast: string | undefined;

  async function finishElement() {
    const parsed = await safeParseJSON({ text: tail });
    if (!parsed.success) return false;
    elements.append(parsed.value);
    lastValue = parsed.value;
    tail = '';
    return true;
  }

  return async function parse(
    text: string,
    delta: string,
  ): Promise<JsonArraySnapshot | 'fallback' | 'prefix' | undefined> {
    if (phase === 'prefix') {
      const match =
        /^[ \t\r\n]*(?:\{[ \t\r\n]*"([a-zA-Z0-9_-]+)"[ \t\r\n]*:[ \t\r\n]*)?\[/.exec(
          text,
        );
      if (!match) {
        // Publish partials such as {} normally until the array starts.
        return text.length < 256 && !text.includes('[') ? 'prefix' : 'fallback';
      }
      key = match[1];
      if (key === '__proto__') return 'fallback';
      phase = 'array';
      delta = text.slice(match[0].length);
    }

    for (const char of delta) {
      if (!tail && /[ \t\r\n]/.test(char)) continue;
      if (phase !== 'array') {
        if (phase === 'suffix' && char === '}') {
          phase = 'done';
          continue;
        }
        // Further properties, duplicate keys or malformed suffixes.
        return 'fallback';
      }
      if (!inString && depth === 0 && (char === ',' || char === ']')) {
        if (tail) {
          if (!(await finishElement())) return 'fallback';
        } else if (
          !awaitingDelimiter &&
          (char === ',' || elements.length > 0)
        ) {
          return 'fallback';
        }
        awaitingDelimiter = false;
        if (char === ']') phase = key === undefined ? 'done' : 'suffix';
        continue;
      }
      if (awaitingDelimiter) return 'fallback';
      tail += char;
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') {
        inString = true;
      } else if (char === '{' || char === '[') {
        // Bound recursion when copying nested values on replay.
        if (++depth > 256) return 'fallback';
      } else if (char === '}' || char === ']') {
        if (--depth < 0) return 'fallback';
      }
    }

    let pending: JSONValue | undefined;
    if (tail) {
      // A closed container can't grow further, even before its comma arrives.
      if (!inString && depth === 0 && (tail[0] === '{' || tail[0] === '[')) {
        if (!(await finishElement())) return 'fallback';
        awaitingDelimiter = true;
      } else {
        const { value } = await parsePartialJson('[' + tail);
        if (!Array.isArray(value) || value.length > 1) return 'fallback';
        pending = value[0];
      }
    }

    const length = elements.length + Number(pending !== undefined);
    // A partial number can change without the array growing. The earlier
    // elements are already fixed, so only compare the final value.
    const last = JSON.stringify(pending === undefined ? lastValue : pending);
    if (previousLength === length && previousLast === last) return;
    previousLength = length;
    previousLast = last;
    return new JsonArraySnapshot(elements, key, pending);
  };
}
