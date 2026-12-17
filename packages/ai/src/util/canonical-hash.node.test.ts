import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { canonicalJSON } from './canonical-hash';

describe('canonicalJSON cross-realm values', () => {
  it('accepts plain objects created in another realm', () => {
    const value = runInNewContext('({ b: 2, a: { c: 1 } })');
    expect(Object.getPrototypeOf(value)).not.toBe(Object.prototype);
    expect(canonicalJSON(value)).toBe('{"a":{"c":1},"b":2}');
  });
});
