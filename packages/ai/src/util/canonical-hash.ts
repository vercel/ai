import { convertUint8ArrayToBase64 } from '@ai-sdk/provider-utils';

const encoder = new TextEncoder();

/**
 * Deterministic JSON serialization: object keys are sorted so that two
 * structurally-equal values always produce the same string regardless of key
 * insertion order. Used as the input to content hashing.
 *
 * The encoding is injective over the values it accepts: values that JSON
 * cannot represent get distinct tagged forms instead of collapsing onto
 * `null` or `{}`, and values that cannot be encoded distinctly are rejected.
 */
export function canonicalJSON(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'number':
      if (Number.isNaN(value)) {
        return 'NaN';
      }
      if (!Number.isFinite(value)) {
        return value > 0 ? 'Infinity' : '-Infinity';
      }
      return Object.is(value, -0) ? '-0' : JSON.stringify(value);
    case 'bigint':
      return `${value}n`;
    case 'object':
      return canonicalObjectJSON(value);
    default:
      throw new TypeError(
        `canonicalJSON: unsupported value of type ${typeof value}`,
      );
  }
}

function canonicalObjectJSON(value: object): string {
  if (Array.isArray(value)) {
    // Array.from visits holes as undefined, so `Array(1)` does not join to `[]`.
    return `[${Array.from(value, element => canonicalJSON(element)).join(',')}]`;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? 'Date(Invalid)'
      : `Date(${JSON.stringify(value.toISOString())})`;
  }
  if (!isPlainObject(value)) {
    throw new TypeError(
      `canonicalJSON: unsupported object ${Object.prototype.toString.call(value)}`,
    );
  }
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .sort()
    .map(k => `${JSON.stringify(k)}:${canonicalJSON(record[k])}`);
  return `{${entries.join(',')}}`;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null) {
    return true;
  }
  if (Object.getPrototypeOf(prototype) !== null) {
    return false;
  }
  const constructor = prototype.constructor;
  return (
    typeof constructor === 'function' &&
    constructor.name === 'Object' &&
    constructor.prototype === prototype
  );
}

export function toBase64url(bytes: Uint8Array): string {
  return convertUint8ArrayToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Canonical SHA-256 digest (base64url) of an arbitrary JSON-serializable value.
 */
export async function hashCanonical(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(canonicalJSON(value)),
  );
  return toBase64url(new Uint8Array(digest));
}
