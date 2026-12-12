import { describe, expect, test } from 'vitest';
import { isPlainJSONValue, isSameJSONValue } from './utils';

describe('isPlainJSONValue', () => {
  test('accepts plain JSON values and undefined object properties', () => {
    expect(isPlainJSONValue({ value: null })).toBe(true);
    expect(isPlainJSONValue({ value: 'text' })).toBe(true);
    expect(isPlainJSONValue({ value: 1 })).toBe(true);
    expect(isPlainJSONValue({ value: false })).toBe(true);
    expect(
      isPlainJSONValue({
        value: { list: [1, { nested: 'value' }], skipped: undefined },
      }),
    ).toBe(true);
    expect(isPlainJSONValue({ value: Object.create(null) })).toBe(true);
  });

  test('accepts shared references that are not cycles', () => {
    const shared = { value: 1 };
    expect(isPlainJSONValue({ value: [shared, shared] })).toBe(true);
  });

  test('rejects values that are not plain JSON', () => {
    expect(isPlainJSONValue({ value: undefined })).toBe(false);
    expect(isPlainJSONValue({ value: new Date() })).toBe(false);
    expect(isPlainJSONValue({ value: new (class Value {})() })).toBe(false);
    expect(isPlainJSONValue({ value: [1n] })).toBe(false);
    const cyclic: Record<string, unknown> = Object.create(null);
    cyclic.self = cyclic;
    expect(isPlainJSONValue({ value: cyclic })).toBe(false);
  });
});

describe('isSameJSONValue', () => {
  test('treats equal primitives, arrays, and objects regardless of key order', () => {
    expect(isSameJSONValue({ left: null, right: null })).toBe(true);
    expect(isSameJSONValue({ left: 'a', right: 'a' })).toBe(true);
    expect(isSameJSONValue({ left: 1, right: 1 })).toBe(true);
    expect(isSameJSONValue({ left: true, right: true })).toBe(true);
    expect(
      isSameJSONValue({
        left: { a: 1, b: [true, { c: 'x', d: null }] },
        right: { b: [true, { d: null, c: 'x' }], a: 1 },
      }),
    ).toBe(true);
    expect(
      isSameJSONValue({
        left: { a: 1 },
        right: { a: 1, skipped: undefined },
      }),
    ).toBe(true);
  });

  test('rejects different values, types, array orders, or keys', () => {
    expect(isSameJSONValue({ left: 1, right: '1' })).toBe(false);
    expect(isSameJSONValue({ left: null, right: {} })).toBe(false);
    expect(isSameJSONValue({ left: [1, 2], right: [2, 1] })).toBe(false);
    expect(isSameJSONValue({ left: [1], right: [1, 2] })).toBe(false);
    expect(isSameJSONValue({ left: { a: 1 }, right: { a: 2 } })).toBe(false);
    expect(isSameJSONValue({ left: { a: 1 }, right: { b: 1 } })).toBe(false);
    expect(isSameJSONValue({ left: { a: 1 }, right: { a: 1, b: 2 } })).toBe(
      false,
    );
  });
});
