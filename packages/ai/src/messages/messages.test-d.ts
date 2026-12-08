import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import {
  extractSummary,
  markSummaryMessage,
  tokenUsage,
  type TokenUsageRecord,
  type TokenUsageSnapshot,
  type TokenUsageTotals,
} from './index';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

describe('messages helpers type safety', () => {
  it('preserves extended ModelMessage union types across summary helpers and types tokenUsage', () => {
    const history: readonly EveStoredHistoryMessage[] = [];
    const usage = tokenUsage();

    expectTypeOf(usage.last).toEqualTypeOf<TokenUsageRecord | undefined>();
    expectTypeOf(usage.records).toEqualTypeOf<readonly TokenUsageRecord[]>();
    expectTypeOf(usage.totals).toEqualTypeOf<TokenUsageTotals>();
    expectTypeOf(usage.toJSON()).toEqualTypeOf<TokenUsageSnapshot>();

    const extracted = extractSummary(history);
    expectTypeOf(extracted.summary).toEqualTypeOf<
      EveStoredHistoryMessage | undefined
    >();
    expectTypeOf(extracted.messages).toEqualTypeOf<EveStoredHistoryMessage[]>();

    const marked = markSummaryMessage({
      role: 'user',
      kind: 'context.compaction' as const,
      content: 'summary',
    });
    expectTypeOf(marked.kind).toEqualTypeOf<'context.compaction'>();
    expectTypeOf(marked.summary).toEqualTypeOf<true>();

    const markedFromFalse = markSummaryMessage({
      role: 'user',
      kind: 'context.compaction' as const,
      content: 'summary',
      summary: false as const,
    });
    expectTypeOf(markedFromFalse.role).toEqualTypeOf<'user'>();
    expectTypeOf(markedFromFalse.kind).toEqualTypeOf<'context.compaction'>();
    expectTypeOf(markedFromFalse.content).toEqualTypeOf<string>();
    expectTypeOf(markedFromFalse.summary).toEqualTypeOf<true>();
    expectTypeOf(markedFromFalse).toExtend<EveStoredHistoryMessage>();

    const unionMessage = {} as EveStoredHistoryMessage;
    const markedUnion = markSummaryMessage(unionMessage);
    expectTypeOf(markedUnion.summary).toEqualTypeOf<true>();
    expectTypeOf(markedUnion).toExtend<EveStoredHistoryMessage>();
    if (markedUnion.role === 'user') {
      expectTypeOf(markedUnion.kind).toEqualTypeOf<
        'user' | 'context.compaction'
      >();
    }
  });
});
