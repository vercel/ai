import { expect, it } from 'vitest';
import { prepareRetries } from './prepare-retries';

it('should set default values correctly when no input is provided', () => {
  const defaultResult = prepareRetries({
    maxRetries: undefined,
    abortSignal: undefined,
  });
  expect(defaultResult.maxRetries).toBe(2);
});

it('should accept Infinity for maxRetries', () => {
  const result = prepareRetries({
    maxRetries: Infinity,
    abortSignal: undefined,
  });
  expect(result.maxRetries).toBe(Infinity);
});

it('should reject Infinity for streamRetries and reject negative or non-integer values', () => {
  expect(() =>
    prepareRetries({
      maxRetries: Infinity,
      abortSignal: undefined,
      parameter: 'streamRetries',
    }),
  ).toThrow('streamRetries must be an integer');

  expect(() =>
    prepareRetries({
      maxRetries: -Infinity,
      abortSignal: undefined,
    }),
  ).toThrow('maxRetries must be an integer');

  expect(() =>
    prepareRetries({
      maxRetries: 1.5,
      abortSignal: undefined,
    }),
  ).toThrow('maxRetries must be an integer');

  expect(() =>
    prepareRetries({
      maxRetries: -1,
      abortSignal: undefined,
    }),
  ).toThrow('maxRetries must be >= 0');
});
