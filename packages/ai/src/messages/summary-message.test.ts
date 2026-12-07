import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { convertToLanguageModelPrompt } from '../prompt/convert-to-language-model-prompt';
import { convertToModelMessages } from '../ui/convert-to-model-messages';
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
  it('marks and detects a summary message via metadata while preserving custom fields and providerOptions', () => {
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
    expect(marked.metadata).toEqual({
      generation: 2,
      source: 'eve',
      summary: true,
    });
    expect(marked.providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } },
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
    expect(summary.metadata).toEqual({ summary: true });
    expect(summary.providerOptions).toBeUndefined();
    expect(isSummaryMessage(summary)).toBe(true);
    expect(getSummaryMetadata(summary)).toBeUndefined();
  });

  it('does not forward metadata to providers in convertToLanguageModelPrompt', async () => {
    const summary = createSummaryMessage('Earlier summary', {
      metadata: { generation: 3 },
    });

    const prompt = await convertToLanguageModelPrompt({
      prompt: {
        instructions: undefined,
        messages: [summary],
      },
      supportedUrls: {},
      download: undefined,
    });

    expect(prompt).toEqual([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Earlier summary' }],
        providerOptions: undefined,
      },
    ]);
    expect('metadata' in prompt[0]).toBe(false);
  });

  it('round-trips summary metadata from UIMessage through convertToModelMessages', async () => {
    const modelMessages = await convertToModelMessages([
      {
        role: 'user',
        metadata: { summary: true, generation: 2 },
        parts: [{ type: 'text', text: 'Compacted summary' }],
      },
      {
        role: 'user',
        parts: [{ type: 'text', text: 'Follow-up question' }],
      },
    ]);

    expect(isSummaryMessage(modelMessages[0])).toBe(true);
    expect(getSummaryMetadata(modelMessages[0])).toEqual({ generation: 2 });
    expect(isSummaryMessage(modelMessages[1])).toBe(false);

    const extracted = extractSummary(modelMessages);
    expect(extracted.summaryIndex).toBe(0);
    expect(extracted.messages).toHaveLength(1);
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

  it('ignores ordinary application metadata with non-boolean summary values', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: 'Here is a long article...',
        metadata: { summary: 'preview text' },
      },
      {
        role: 'assistant',
        content: 'Got it.',
        metadata: { summary: { preview: 'short' } },
      },
    ];

    expect(isSummaryMessage(messages[0])).toBe(false);
    expect(isSummaryMessage(messages[1])).toBe(false);

    const result = extractSummary(messages);
    expect(result.summary).toBeUndefined();
    expect(result.summaryIndex).toBe(-1);
    expect(result.messages).toEqual(messages);
  });
});
