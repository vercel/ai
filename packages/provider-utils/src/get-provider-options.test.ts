import { describe, expect, expectTypeOf, it } from 'vitest';
import { getProviderOptions } from './get-provider-options';

describe('getProviderOptions', () => {
  it('returns the original options for the selected provider', () => {
    const options = { enabled: false, extra: 1 };
    const result = getProviderOptions<{ enabled: boolean }>(
      { first: { enabled: true }, second: options },
      'second',
    );

    expectTypeOf(result).toEqualTypeOf<{ enabled: boolean } | undefined>();
    expect(result).toBe(options);
  });

  it('returns undefined for a missing or null namespace', () => {
    expect(getProviderOptions(undefined, 'first')).toBeUndefined();
    expect(getProviderOptions({ second: {} }, 'first')).toBeUndefined();
    expect(getProviderOptions({ first: null }, 'first')).toBeUndefined();
  });
});
