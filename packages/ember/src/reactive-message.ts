/**
 * The streaming bridge between `AbstractChat` and Ember's tracking.
 *
 * `AbstractChat` hands the state the same mutable message object on every streamed chunk.
 * Instead of swapping it in (which invalidates the whole message, and with an array copy the whole
 * list), the state keeps its own reactive copy and patches it: a message is a `trackedObject`, its
 * `parts` a `trackedArray` of `trackedObject` parts, and only keys whose value changed are written.
 * One token therefore dirties one tag: the `text` of one part.
 */
import { trackedArray, trackedObject } from '@ember/reactive/collections';
import { isDeepEqualData, type UIMessage } from 'ai';

type Part = UIMessage['parts'][number];
type AnyRecord = Record<string, unknown>;

const reactiveValues = new WeakSet<object>();

/** Whether a value is a reactive message or part created by this module. */
export function isReactive(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && reactiveValues.has(value)
  );
}

function isPlainObject(value: unknown): value is AnyRecord {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Deep copy of plain objects and arrays, stripping reactive proxies. Anything else (Date, File,
 * Blob, typed arrays, class instances) is kept by reference, as `structuredClone` cannot copy
 * proxies and upstream never mutates those.
 */
export function toPlain<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(toPlain) as T;
  }
  if (isPlainObject(value) || isReactive(value)) {
    const copy: AnyRecord = {};
    for (const key of Object.keys(value as AnyRecord)) {
      copy[key] = toPlain((value as AnyRecord)[key]);
    }
    return copy as T;
  }
  return value;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  )
    return false;
  return isDeepEqualData(a, b);
}

function toReactivePart(part: Part): Part {
  if (isReactive(part)) return part;
  const reactive = trackedObject(toPlain(part) as AnyRecord) as unknown as Part;
  reactiveValues.add(reactive);
  return reactive;
}

/** Copy a message into reactive storage. Reactive messages are returned as they are. */
export function toReactiveMessage<M extends UIMessage>(message: M): M {
  if (isReactive(message)) return message;
  const { parts, ...rest } = message as M & AnyRecord;
  const record = toPlain(rest) as AnyRecord;
  record['parts'] = trackedArray((parts ?? []).map(toReactivePart));
  const reactive = trackedObject(record) as unknown as M;
  reactiveValues.add(reactive);
  return reactive;
}

function partKey(part: Part): string {
  const record = part as AnyRecord;
  const id = record['toolCallId'] ?? record['id'];
  return `${String(record['type'])}:${typeof id === 'string' ? id : ''}`;
}

/** Write only the keys of `target` that differ from `source`, and remove keys `source` lacks. */
function patchRecord(
  targetRecord: object,
  sourceRecord: object,
  skip?: string,
): void {
  const target = targetRecord as AnyRecord;
  const source = sourceRecord as AnyRecord;
  for (const key of Object.keys(source)) {
    if (key === skip) continue;
    const next = source[key];
    if (!sameValue(target[key], next)) {
      target[key] = toPlain(next);
    }
  }
  for (const key of Object.keys(target)) {
    if (key !== skip && !(key in source)) {
      delete target[key];
    }
  }
}

function patchParts(target: Part[], source: readonly Part[]): void {
  const shared = Math.min(target.length, source.length);
  for (let i = 0; i < shared; i++) {
    const current = target[i]!;
    const next = source[i]!;
    if (current === next) continue;
    if (partKey(current) === partKey(next)) {
      patchRecord(current, next);
    } else {
      target[i] = toReactivePart(next);
    }
  }
  if (source.length > target.length) {
    target.push(...source.slice(target.length).map(toReactivePart));
  } else if (source.length < target.length) {
    target.splice(source.length);
  }
}

/**
 * Patch a reactive message in place so it equals `source`. Returns false when the ids differ
 * (the caller replaces the slot instead).
 */
export function patchMessage<M extends UIMessage>(
  target: M,
  source: M,
): boolean {
  if (target === source) return true;
  if (target.id !== source.id) return false;
  patchRecord(target, source, 'parts');
  patchParts(target.parts, source.parts);
  return true;
}
