import { describe, expectTypeOf, it } from 'vitest';
import {
  tokenUsage,
  type TokenUsageRecord,
  type TokenUsageSnapshot,
  type TokenUsageTotals,
} from './index';

describe('messages helpers type safety', () => {
  it('exposes strongly typed records, last, totals, and snapshot on tokenUsage', () => {
    const usage = tokenUsage();

    expectTypeOf(usage.last).toEqualTypeOf<TokenUsageRecord | undefined>();
    expectTypeOf(usage.records).toEqualTypeOf<readonly TokenUsageRecord[]>();
    expectTypeOf(usage.totals).toEqualTypeOf<TokenUsageTotals>();
    expectTypeOf(usage.toJSON()).toEqualTypeOf<TokenUsageSnapshot>();
  });
});
