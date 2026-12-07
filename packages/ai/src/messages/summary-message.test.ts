import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import {
  createSummaryMessage,
  extractSummary,
  getSummaryMetadata,
  isSummaryMessage,
  markSummaryMessage,
} from './summary-message';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

describe('summary-message', () => {
  it('marks and detects a summary message while preserving custom fields and providerOptions', () => {
    const original: EveStoredHistoryMessage = {
      role: 'user',
      kind: 'context.compaction',
      content: 'Summary so far',
      providerOptions: {
        anthropic: { cacheControl: { type: 'ephemeral' } },
      },
    };

    const marked = markSummaryMessage(original, {
      metadata: { generation: 2, source: 'eve' },
    });

    expect(isSummaryMessage(original)).toBe(false);
    expect(isSummaryMessage(marked)).toBe(true);
    expect(marked.kind).toBe('context.compaction');
    expect(marked.providerOptions?.anthropic).toEqual({
      cacheControl: { type: 'ephemeral' },
    });
    expect(getSummaryMetadata(marked)).toEqual({
      generation: 2,
      source: 'eve',
    });
  });

  it('creates a marked user summary message via createSummaryMessage', () => {
    const summary = createSummaryMessage('Key facts from earlier turns.');

    expect(summary.role).toBe('user');
    expect(summary.content).toBe('Key facts from earlier turns.');
    expect(isSummaryMessage(summary)).toBe(true);
    expect(getSummaryMetadata(summary)).toBeUndefined();
  });

  it('extracts the latest summary message and removes all marked summaries from remaining messages', () => {
    const olderSummary = createSummaryMessage('Old summary');
    const newerSummary = createSummaryMessage('Newer summary', {
      metadata: { turn: 5 },
    });
    const userMsg: ModelMessage = { role: 'user', content: 'Next question' };
    const assistantMsg: ModelMessage = { role: 'assistant', content: 'Answer' };

    const result = extractSummary([
      olderSummary,
      userMsg,
      newerSummary,
      assistantMsg,
    ]);

    expect(result.summary).toBe(newerSummary);
    expect(result.summaryIndex).toBe(2);
    expect(result.messages).toEqual([userMsg, assistantMsg]);
  });

  it('returns undefined and -1 when no summary messages are present', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
    ];

    const result = extractSummary(messages);

    expect(result.summary).toBeUndefined();
    expect(result.summaryIndex).toBe(-1);
    expect(result.messages).toEqual(messages);
  });
});
