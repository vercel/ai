import type { ModelMessage } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { tokenUsage } from './token-usage';

describe('tokenUsage', () => {
  it('stores per-request input/output consumption and cumulative totals', () => {
    const usage = tokenUsage();
    const m1: ModelMessage[] = [{ role: 'user', content: 'Hello' }];
    const m2: ModelMessage[] = [
      ...m1,
      { role: 'assistant', content: 'Hi there!' },
      { role: 'user', content: 'Tell me about AI SDK.' },
    ];

    usage.record({
      messages: m1,
      usage: {
        inputTokens: 1_200,
        inputTokenDetails: {
          noCacheTokens: 1_200,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        outputTokens: 80,
        outputTokenDetails: { textTokens: 80, reasoningTokens: 0 },
        totalTokens: 1_280,
      },
    });

    usage.record({
      messages: m2,
      usage: {
        inputTokens: 1_500,
        inputTokenDetails: {
          noCacheTokens: 300,
          cacheReadTokens: 1_200,
          cacheWriteTokens: 0,
        },
        outputTokens: 200,
        outputTokenDetails: { textTokens: 200, reasoningTokens: 0 },
        totalTokens: 1_700,
      },
    });

    expect(usage.records).toEqual([
      {
        messageCount: 1,
        inputTokens: 1_200,
        outputTokens: 80,
        totalTokens: 1_280,
        cachedInputTokens: 0,
      },
      {
        messageCount: 3,
        inputTokens: 1_500,
        outputTokens: 200,
        totalTokens: 1_700,
        cachedInputTokens: 1_200,
      },
    ]);
    expect(usage.totals).toEqual({
      inputTokens: 2_700,
      outputTokens: 280,
      totalTokens: 2_980,
    });
  });

  it('returns exact provider count on exact match and calibrates ratio + fixed overhead from deltas', () => {
    const usage = tokenUsage({
      estimate: messages => messages.length * 100,
    });

    const step1: ModelMessage[] = [{ role: 'user', content: 'Turn 1' }];
    expect(usage.measure(step1)).toEqual({
      inputTokens: 100,
      fixedTokens: 0,
      calibrationRatio: 1,
      source: 'estimated',
    });

    usage.record({
      messages: step1,
      usage: {
        inputTokens: 1_200,
        inputTokenDetails: {
          noCacheTokens: 1_200,
          cacheReadTokens: undefined,
          cacheWriteTokens: undefined,
        },
        outputTokens: 50,
        outputTokenDetails: { textTokens: 50, reasoningTokens: undefined },
        totalTokens: 1_250,
      },
    });

    expect(usage.measure(step1)).toMatchObject({
      inputTokens: 1_200,
      source: 'provider',
    });

    const step2: ModelMessage[] = [
      ...step1,
      { role: 'assistant', content: 'Answer 1' },
      { role: 'user', content: 'Turn 2' },
    ];
    usage.record({
      messages: step2,
      usage: {
        inputTokens: 1_600,
        inputTokenDetails: {
          noCacheTokens: 1_600,
          cacheReadTokens: undefined,
          cacheWriteTokens: undefined,
        },
        outputTokens: 60,
        outputTokenDetails: { textTokens: 60, reasoningTokens: undefined },
        totalTokens: 1_660,
      },
    });

    const step3: ModelMessage[] = [
      ...step2,
      { role: 'assistant', content: 'Answer 2' },
    ];
    expect(usage.measure(step3)).toEqual({
      inputTokens: 1_800,
      fixedTokens: 1_000,
      calibrationRatio: 2,
      source: 'calibrated',
    });

    const compacted: ModelMessage[] = [
      { role: 'user', content: 'Summary' },
      { role: 'user', content: 'Turn 2' },
    ];
    expect(usage.measure(compacted)).toEqual({
      inputTokens: 1_400,
      fixedTokens: 1_000,
      calibrationRatio: 2,
      source: 'calibrated',
    });

    expect(usage.countTokens(compacted)).toBe(400);
  });

  it('pairs onStepStart and onStepEnd hooks and round-trips through toJSON()', () => {
    const usage = tokenUsage();
    const messages: ModelMessage[] = [{ role: 'user', content: 'Ping' }];

    usage.onStepStart({ messages });
    usage.onStepEnd({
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
    expect(restored.measure(messages)).toEqual({
      inputTokens: 500,
      fixedTokens: usage.measure(messages).fixedTokens,
      calibrationRatio: usage.measure(messages).calibrationRatio,
      source: 'provider',
    });
  });

  it('does not overcount inline binary data or encrypted custom compaction payloads', () => {
    const usage = tokenUsage();
    const withEncrypted: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          {
            type: 'custom',
            kind: 'openai.compaction',
            providerOptions: {
              openai: {
                itemId: 'cmp_1',
                encryptedContent: 'A'.repeat(200_000),
              },
            },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: new Uint8Array(100_000),
          },
        ],
      },
    ];

    const tokens = usage.countTokens(withEncrypted);
    expect(tokens).toBeGreaterThan(900);
    expect(tokens).toBeLessThan(2_000);
  });
});
