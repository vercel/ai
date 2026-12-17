import type {
  ModelMessage,
  UserModelMessage,
} from '@ai-sdk/provider-utils-core';
import { describe, expect, it } from 'vitest';
import { mapToolResults } from './map-tool-results';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

describe('mapToolResults', () => {
  it('truncates older tool results based on exchangesFromEnd and preserves untouched message references', () => {
    const userMsg: EveStoredHistoryMessage = {
      role: 'user',
      kind: 'user',
      content: 'Read three files',
    };
    const messages: EveStoredHistoryMessage[] = [
      userMsg,
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: { path: 'a.ts' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'readFile',
            output: { type: 'text', value: 'A'.repeat(100) },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-2',
            toolName: 'readFile',
            input: { path: 'b.ts' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-2',
            toolName: 'readFile',
            output: { type: 'text', value: 'B'.repeat(100) },
          },
        ],
      },
    ];

    const seen: Array<{
      toolCallId: string;
      exchangesFromEnd: number;
      role: string;
    }> = [];

    const mapped = mapToolResults(messages, ctx => {
      seen.push({
        toolCallId: ctx.toolCallId,
        exchangesFromEnd: ctx.exchangesFromEnd,
        role: ctx.role,
      });

      if (ctx.exchangesFromEnd > 0 && ctx.output.type === 'text') {
        return { type: 'text', value: `${ctx.output.value.slice(0, 10)}...` };
      }
    });

    expect(seen).toEqual([
      { toolCallId: 'call-1', exchangesFromEnd: 1, role: 'tool' },
      { toolCallId: 'call-2', exchangesFromEnd: 0, role: 'tool' },
    ]);

    // Untouched messages retain reference identity
    expect(mapped[0]).toBe(userMsg);
    expect(mapped[4]).toBe(messages[4]);

    // Older tool result was shortened without mutating input
    expect(mapped[2]).not.toBe(messages[2]);
    expect(
      mapped[2].role === 'tool' &&
        mapped[2].content[0].type === 'tool-result' &&
        mapped[2].content[0].output,
    ).toEqual({ type: 'text', value: 'AAAAAAAAAA...' });

    expect(
      messages[2].role === 'tool' &&
        messages[2].content[0].type === 'tool-result' &&
        messages[2].content[0].output,
    ).toEqual({ type: 'text', value: 'A'.repeat(100) });
  });

  it('also supports transforming provider-executed tool results inside assistant messages', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Search the web' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'srv-1',
            toolName: 'web_search',
            input: { query: 'ai sdk' },
            providerExecuted: true,
          },
          {
            type: 'tool-result',
            toolCallId: 'srv-1',
            toolName: 'web_search',
            output: { type: 'json', value: { results: ['big payload'] } },
          },
        ],
      },
    ];

    const mapped = mapToolResults(messages, ({ role, toolName }) =>
      role === 'assistant' && toolName === 'web_search'
        ? { type: 'text', value: '[offloaded search results]' }
        : undefined,
    );

    expect(mapped[1].role).toBe('assistant');
    const content = mapped[1].content;
    expect(
      Array.isArray(content) &&
        content[1].type === 'tool-result' &&
        content[1].output,
    ).toEqual({
      type: 'text',
      value: '[offloaded search results]',
    });
  });
});
