import type { ModelMessage, UserModelMessage } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { pruneMessages } from '../generate-text/prune-messages';
import { cloneModelMessages } from '../prompt/clone-model-message';
import { convertToLanguageModelPrompt } from '../prompt/convert-to-language-model-prompt';
import { modelMessageSchema } from '../prompt/message';
import {
  createSummaryMessage,
  extractSummary,
  isSummaryMessage,
  markSummaryMessage,
} from './summary-message';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

describe('summary-message', () => {
  it('marks and detects a summary message via summary while preserving custom fields and providerOptions', () => {
    const original: EveStoredHistoryMessage = {
      role: 'user',
      kind: 'context.compaction',
      content: 'Summary so far',
      providerOptions: {
        anthropic: { cacheControl: { type: 'ephemeral' } },
      },
    };

    const marked = markSummaryMessage(original);

    expect(isSummaryMessage(original)).toBe(false);
    expect(isSummaryMessage(marked)).toBe(true);
    expect(marked.kind).toBe('context.compaction');
    expect(marked.summary).toBe(true);
    expect(marked.providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } },
    });
  });

  it('overwrites summary: false when marking a message as a summary', () => {
    const original = {
      role: 'user' as const,
      content: 'Earlier summary',
      summary: false as const,
    };

    const marked = markSummaryMessage(original);

    expect(original.summary).toBe(false);
    expect(isSummaryMessage(original)).toBe(false);
    expect(marked.role).toBe('user');
    expect(marked.content).toBe('Earlier summary');
    expect(marked.summary).toBe(true);
    expect(isSummaryMessage(marked)).toBe(true);
  });

  it('creates a marked user summary message via createSummaryMessage', () => {
    const summary = createSummaryMessage('Key facts from earlier turns.');

    expect(summary.role).toBe('user');
    expect(summary.content).toBe('Key facts from earlier turns.');
    expect(summary.summary).toBe(true);
    expect(summary.providerOptions).toBeUndefined();
    expect(isSummaryMessage(summary)).toBe(true);
  });

  it('does not forward summary to providers in convertToLanguageModelPrompt', async () => {
    const summary = createSummaryMessage('Earlier summary');
    const assistantSummary = markSummaryMessage({
      role: 'assistant',
      content: 'Assistant summary',
    });

    const prompt = await convertToLanguageModelPrompt({
      prompt: {
        instructions: undefined,
        messages: [summary, assistantSummary],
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
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Assistant summary' }],
        providerOptions: undefined,
      },
    ]);
    expect('summary' in prompt[0]).toBe(false);
    expect('summary' in prompt[1]).toBe(false);
  });

  it('validates the summary field in modelMessageSchema', () => {
    expect(
      modelMessageSchema.safeParse({
        role: 'user',
        content: 'Compacted summary',
        summary: true,
      }).success,
    ).toBe(true);

    expect(
      modelMessageSchema.safeParse({
        role: 'assistant',
        content: 'Regular reply',
        summary: false,
      }).success,
    ).toBe(true);

    expect(
      modelMessageSchema.safeParse({
        role: 'user',
        content: 'Invalid summary value',
        summary: 'yes',
      }).success,
    ).toBe(false);
  });

  it('preserves summary across cloneModelMessages and pruneMessages', () => {
    const summary = createSummaryMessage('Earlier summary');
    const cloned = cloneModelMessages([summary]);
    expect(cloned[0].summary).toBe(true);
    expect(isSummaryMessage(cloned[0])).toBe(true);

    const pruned = pruneMessages({
      messages: [summary, { role: 'assistant', content: 'Answer' }],
      reasoning: 'all',
    });
    expect(pruned[0].summary).toBe(true);
    expect(isSummaryMessage(pruned[0])).toBe(true);
  });

  it('extracts the latest summary message and removes all marked summaries from remaining messages', () => {
    const olderSummary = createSummaryMessage('Old summary');
    const newerSummary = createSummaryMessage('Newer summary');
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
      { role: 'assistant', content: 'Hello', summary: false },
    ];

    const result = extractSummary(messages);

    expect(result.summary).toBeUndefined();
    expect(result.summaryIndex).toBe(-1);
    expect(result.messages).toEqual(messages);
  });
});
