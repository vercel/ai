import { describe, expect, it } from 'vitest';
import { canonicalJSON, hashCanonical } from './canonical-hash';

describe('canonicalJSON', () => {
  it('is independent of key insertion order', () => {
    expect(canonicalJSON({ a: 1, b: 2 })).toBe(canonicalJSON({ b: 2, a: 1 }));
  });

  it('sorts keys recursively', () => {
    expect(canonicalJSON({ b: { y: 1, x: 2 }, a: [3, { d: 1, c: 2 }] })).toBe(
      '{"a":[3,{"c":2,"d":1}],"b":{"x":2,"y":1}}',
    );
  });

  it('serializes primitives and null/undefined', () => {
    expect(canonicalJSON(null)).toBe('null');
    expect(canonicalJSON(undefined)).toBe('undefined');
    expect(canonicalJSON('x')).toBe('"x"');
    expect(canonicalJSON(42)).toBe('42');
  });

  it('distinguishes undefined array elements from null', () => {
    expect(canonicalJSON([])).toBe('[]');
    expect(canonicalJSON([undefined])).toBe('[undefined]');
    expect(canonicalJSON([null])).toBe('[null]');
    expect(canonicalJSON({ values: [undefined] })).toBe(
      '{"values":[undefined]}',
    );
  });

  it('treats array holes as undefined', () => {
    expect(canonicalJSON(Array(1))).toBe('[undefined]');
    expect(canonicalJSON(Array(1))).not.toBe(canonicalJSON([]));
  });

  it('distinguishes non-finite numbers from null', () => {
    expect(canonicalJSON(NaN)).toBe('NaN');
    expect(canonicalJSON(Infinity)).toBe('Infinity');
    expect(canonicalJSON(-Infinity)).toBe('-Infinity');
    expect(canonicalJSON({ value: NaN })).not.toBe(
      canonicalJSON({ value: null }),
    );
    expect(canonicalJSON({ value: Infinity })).not.toBe(
      canonicalJSON({ value: null }),
    );
  });

  it('distinguishes negative zero from zero', () => {
    expect(canonicalJSON(-0)).toBe('-0');
    expect(canonicalJSON(-0)).not.toBe(canonicalJSON(0));
  });

  it('distinguishes undefined properties from missing and null ones', () => {
    expect(canonicalJSON({ a: undefined })).toBe('{"a":undefined}');
    expect(canonicalJSON({ a: undefined })).not.toBe(canonicalJSON({}));
    expect(canonicalJSON({ a: undefined })).not.toBe(
      canonicalJSON({ a: null }),
    );
  });

  it('encodes Date by its time value instead of an empty object', () => {
    expect(canonicalJSON(new Date(0))).toBe('Date("1970-01-01T00:00:00.000Z")');
    expect(canonicalJSON(new Date(0))).not.toBe(canonicalJSON({}));
    expect(canonicalJSON(new Date(0))).not.toBe(canonicalJSON(new Date(1)));
    expect(canonicalJSON(new Date(NaN))).toBe('Date(Invalid)');
  });

  it('encodes bigint distinctly from numbers and strings', () => {
    expect(canonicalJSON(1n)).toBe('1n');
    expect(canonicalJSON(1n)).not.toBe(canonicalJSON(1));
    expect(canonicalJSON(1n)).not.toBe(canonicalJSON('1'));
  });

  it('rejects values it cannot encode injectively', () => {
    expect(() => canonicalJSON(Symbol('x'))).toThrow(TypeError);
    expect(() => canonicalJSON(() => {})).toThrow(TypeError);
    expect(() => canonicalJSON(new Map())).toThrow(TypeError);
    expect(() => canonicalJSON(/x/)).toThrow(TypeError);
    expect(() => canonicalJSON(new (class Schema {})())).toThrow(TypeError);
    expect(() => canonicalJSON(Object.create(Object.create(null)))).toThrow(
      TypeError,
    );
  });
});

describe('hashCanonical', () => {
  it('produces a stable base64url digest', async () => {
    const digest = await hashCanonical({ a: 1, b: 2 });
    expect(digest).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await hashCanonical({ a: 1, b: 2 })).toBe(digest);
  });

  it('is independent of key order', async () => {
    expect(await hashCanonical({ a: 1, b: 2 })).toBe(
      await hashCanonical({ b: 2, a: 1 }),
    );
  });

  it('changes when the value changes', async () => {
    expect(await hashCanonical({ a: 1 })).not.toBe(
      await hashCanonical({ a: 2 }),
    );
  });

  it('distinguishes empty arrays from arrays containing undefined', async () => {
    expect(await hashCanonical([])).not.toBe(await hashCanonical([undefined]));
    expect(await hashCanonical({ values: [] })).not.toBe(
      await hashCanonical({ values: [undefined] }),
    );
  });

  it('distinguishes values that JSON.stringify collapses', async () => {
    expect(await hashCanonical({ value: null })).not.toBe(
      await hashCanonical({ value: NaN }),
    );
    expect(await hashCanonical({})).not.toBe(await hashCanonical(new Date(0)));
    expect(await hashCanonical({ a: undefined })).not.toBe(
      await hashCanonical({}),
    );
  });
});
