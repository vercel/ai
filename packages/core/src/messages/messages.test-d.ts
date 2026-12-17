import type {
  ModelMessage,
  UserModelMessage,
} from '@ai-sdk/provider-utils-core';
import { describe, expectTypeOf, it } from 'vitest';
import {
  extractSummary,
  groupMessageExchanges,
  mapToolResults,
  markSummaryMessage,
  splitMessages,
  tokenUsage,
  validateModelMessages,
  type MessageValidationIssue,
  type TokenUsageRecord,
  type TokenUsageSnapshot,
  type TokenUsageTotals,
} from './index';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

describe('messages helpers type safety', () => {
  it('preserves extended ModelMessage union types across all message helpers', () => {
    const history: readonly EveStoredHistoryMessage[] = [];
    const usage = tokenUsage();

    expectTypeOf(usage.last).toEqualTypeOf<TokenUsageRecord | undefined>();
    expectTypeOf(usage.records).toEqualTypeOf<readonly TokenUsageRecord[]>();
    expectTypeOf(usage.totals).toEqualTypeOf<TokenUsageTotals>();
    expectTypeOf(usage.toJSON()).toEqualTypeOf<TokenUsageSnapshot>();

    const exchanges = groupMessageExchanges(history);
    expectTypeOf(exchanges[0].messages).toEqualTypeOf<
      EveStoredHistoryMessage[]
    >();

    const trimmed = mapToolResults(history, () => undefined);
    expectTypeOf(trimmed).toEqualTypeOf<EveStoredHistoryMessage[]>();

    const split = splitMessages({
      messages: trimmed,
      keepRecentExchanges: 4,
    });
    expectTypeOf(split.system).toEqualTypeOf<EveStoredHistoryMessage[]>();
    expectTypeOf(split.custom).toEqualTypeOf<EveStoredHistoryMessage[]>();
    expectTypeOf(split.older).toEqualTypeOf<EveStoredHistoryMessage[]>();
    expectTypeOf(split.recent).toEqualTypeOf<EveStoredHistoryMessage[]>();

    const extracted = extractSummary(split.older);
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

    const checked = validateModelMessages({ messages: trimmed });
    if (checked.valid) {
      expectTypeOf(checked.messages).toEqualTypeOf<EveStoredHistoryMessage[]>();
      expectTypeOf(checked.issues).toEqualTypeOf<[]>();
    } else {
      expectTypeOf(checked.issues).toEqualTypeOf<
        [MessageValidationIssue, ...MessageValidationIssue[]]
      >();
    }
  });
});
