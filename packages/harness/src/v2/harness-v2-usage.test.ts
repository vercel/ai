import { describe, expect, test } from 'vitest';
import {
  createEmptyHarnessV2Usage,
  mergeHarnessV2Usage,
} from './harness-v2-usage';

describe('createEmptyHarnessV2Usage', () => {
  test('returns a usage object with all counters undefined', () => {
    expect(createEmptyHarnessV2Usage()).toEqual({
      inputTokens: {
        total: undefined,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: undefined,
        text: undefined,
        reasoning: undefined,
      },
    });
  });
});

describe('mergeHarnessV2Usage', () => {
  test('returns empty usage when given no usages', () => {
    expect(mergeHarnessV2Usage([])).toEqual(createEmptyHarnessV2Usage());
  });

  test('sums defined counters and keeps counters undefined when all inputs omit them', () => {
    expect(
      mergeHarnessV2Usage([
        {
          inputTokens: {
            total: 100,
            noCache: 80,
            cacheRead: 20,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: 50,
            text: undefined,
            reasoning: 10,
          },
          raw: { step: 1 },
        },
        {
          inputTokens: {
            total: 40,
            noCache: undefined,
            cacheRead: 10,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: 25,
            text: 15,
            reasoning: undefined,
          },
          raw: { step: 2 },
        },
      ]),
    ).toEqual({
      inputTokens: {
        total: 140,
        noCache: 80,
        cacheRead: 30,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: 75,
        text: 15,
        reasoning: 10,
      },
    });
  });
});
