import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import {
  tokenUsage,
  type TokenMeasurement,
  type TokenUsageRecord,
  type TokenUsageSnapshot,
} from './index';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

describe('messages helpers type safety', () => {
  it('supports extended ModelMessage union types with tokenUsage', () => {
    const history: readonly EveStoredHistoryMessage[] = [];
    const usage = tokenUsage();

    expectTypeOf(usage.measure(history)).toEqualTypeOf<TokenMeasurement>();
    expectTypeOf(usage.countTokens(history)).toEqualTypeOf<number>();
    expectTypeOf(usage.records).toEqualTypeOf<readonly TokenUsageRecord[]>();
    expectTypeOf(usage.toJSON()).toEqualTypeOf<TokenUsageSnapshot>();
  });
});
