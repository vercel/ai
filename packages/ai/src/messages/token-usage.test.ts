import { describe, expect, it } from 'vitest';
import { tokenUsage } from './token-usage';

describe('tokenUsage', () => {
  it('records actual per-request provider usage, latest entry, and cumulative totals', () => {
    const usage = tokenUsage();

    expect(usage.last).toBeUndefined();
    expect(usage.records).toEqual([]);

    usage.record(
      {
        inputTokens: 1_200,
        inputTokenDetails: {
          noCacheTokens: 1_000,
          cacheReadTokens: 0,
          cacheWriteTokens: 200,
        },
        outputTokens: 80,
        outputTokenDetails: { textTokens: 60, reasoningTokens: 20 },
        totalTokens: 1_280,
      },
      { stepNumber: 0 },
    );

    usage.record(
      {
        inputTokens: 1_500,
        inputTokenDetails: {
          noCacheTokens: 300,
          cacheReadTokens: 1_200,
          cacheWriteTokens: 0,
        },
        outputTokens: 200,
        outputTokenDetails: { textTokens: 150, reasoningTokens: 50 },
        totalTokens: 1_700,
      },
      { stepNumber: 1, label: 'compaction' },
    );

    expect(usage.records).toEqual([
      {
        inputTokens: 1_200,
        outputTokens: 80,
        totalTokens: 1_280,
        cachedInputTokens: 0,
        cacheWriteTokens: 200,
        reasoningTokens: 20,
        stepNumber: 0,
      },
      {
        inputTokens: 1_500,
        outputTokens: 200,
        totalTokens: 1_700,
        cachedInputTokens: 1_200,
        cacheWriteTokens: 0,
        reasoningTokens: 50,
        stepNumber: 1,
        label: 'compaction',
      },
    ]);

    expect(usage.last).toEqual(usage.records[1]);
    expect(usage.totals).toEqual({
      inputTokens: 2_700,
      outputTokens: 280,
      totalTokens: 2_980,
      cachedInputTokens: 1_200,
      cacheWriteTokens: 200,
      reasoningTokens: 70,
    });
  });

  it('works with onStepEnd, serializes via toJSON(), and supports reset()', () => {
    const usage = tokenUsage();

    usage.onStepEnd({
      stepNumber: 0,
      usage: {
        inputTokens: 500,
        inputTokenDetails: {
          noCacheTokens: 500,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        outputTokens: 25,
        outputTokenDetails: { textTokens: 25, reasoningTokens: 0 },
        totalTokens: 525,
      },
    });

    const restored = tokenUsage({ snapshot: usage.toJSON() });

    expect(restored.records).toEqual(usage.records);
    expect(restored.totals).toEqual(usage.totals);
    expect(restored.last).toEqual(usage.last);

    usage.reset();
    expect(usage.records).toEqual([]);
    expect(usage.last).toBeUndefined();
    expect(restored.records).toHaveLength(1);
  });
});
