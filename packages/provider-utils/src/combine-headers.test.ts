import { describe, it, expect } from 'vitest';
import { combineHeaders } from './combine-headers';

describe('combineHeaders()', () => {
  it('should merge headers from multiple records', () => {
    expect(
      combineHeaders(
        { Authorization: 'Bearer first' },
        { 'Content-Type': 'application/json' },
      ),
    ).toEqual({
      Authorization: 'Bearer first',
      'Content-Type': 'application/json',
    });
  });

  it('should skip undefined records', () => {
    expect(
      combineHeaders(undefined, { 'x-custom': 'value' }, undefined),
    ).toEqual({ 'x-custom': 'value' });
  });

  it('should let later values override earlier values with the same casing', () => {
    expect(
      combineHeaders(
        { Authorization: 'Bearer first' },
        { Authorization: 'Bearer second' },
      ),
    ).toEqual({ Authorization: 'Bearer second' });
  });

  it('should let later values override earlier values regardless of casing', () => {
    const combined = combineHeaders(
      { Authorization: 'Bearer first', 'Content-Type': 'text/plain' },
      { authorization: 'Bearer second', 'content-type': 'application/json' },
    );

    expect(combined).toEqual({
      authorization: 'Bearer second',
      'content-type': 'application/json',
    });
    expect(Object.keys(combined)).toHaveLength(2);
  });

  it('should keep a header named __proto__ as a regular entry', () => {
    const combined = combineHeaders(
      { ['__proto__']: 'first', 'x-custom': 'value' },
      { ['__PROTO__']: 'second' },
    );

    expect(Object.keys(combined).sort()).toEqual(['__PROTO__', 'x-custom']);
    expect(combined['__PROTO__']).toBe('second');
  });

  it('should let __proto__ override an earlier header regardless of casing', () => {
    const combined = combineHeaders(
      { ['__PROTO__']: 'first' },
      { ['__proto__']: 'second' },
    );

    expect(Object.keys(combined)).toEqual(['__proto__']);
    expect(combined['__proto__']).toBe('second');
  });

  it('should remove an earlier header when a later value is undefined, regardless of casing', () => {
    const combined = combineHeaders(
      { Authorization: 'Bearer first' },
      { authorization: undefined },
    );

    expect(Object.keys(combined)).toEqual(['authorization']);
    expect(combined.authorization).toBeUndefined();
  });
});
