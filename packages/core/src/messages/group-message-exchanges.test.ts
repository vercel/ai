import type {
  AssistantModelMessage,
  ModelMessage,
  ToolModelMessage,
  UserModelMessage,
} from '@ai-sdk/provider-utils-core';
import { describe, expect, it } from 'vitest';
import {
  groupMessageExchanges,
  splitMessages,
} from './group-message-exchanges';
import { createSummaryMessage } from './summary-message';

type EveStoredHistoryMessage =
  | Exclude<ModelMessage, UserModelMessage>
  | (UserModelMessage & { readonly kind: 'user' | 'context.compaction' });

function makeToolExchange(
  id: string,
  outputText: string,
): [AssistantModelMessage, ToolModelMessage] {
  return [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: id,
          toolName: 'readFile',
          input: { path: `${id}.ts` },
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: id,
          toolName: 'readFile',
          output: { type: 'text', value: outputText },
        },
      ],
    },
  ];
}

describe('groupMessageExchanges', () => {
  it('groups system, custom, user, assistant, and tool exchanges atomically', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: 'Be helpful.' },
      {
        role: 'assistant',
        content: [
          {
            type: 'custom',
            kind: 'openai.compaction',
            providerOptions: { openai: { itemId: 'cmp_1' } },
          },
        ],
      },
      { role: 'user', content: 'Inspect a.ts' },
      ...makeToolExchange('call-1', 'file contents'),
      { role: 'assistant', content: 'Looks good.' },
    ];

    const exchanges = groupMessageExchanges(messages);

    expect(
      exchanges.map(e => ({
        kind: e.kind,
        start: e.startIndex,
        end: e.endIndex,
      })),
    ).toEqual([
      { kind: 'system', start: 0, end: 1 },
      { kind: 'custom', start: 1, end: 2 },
      { kind: 'user', start: 2, end: 3 },
      { kind: 'tool-exchange', start: 3, end: 5 },
      { kind: 'assistant', start: 5, end: 6 },
    ]);
    expect(exchanges.flatMap(e => e.messages)).toEqual(messages);
  });

  it('keeps multi-message tool approval and result flows inside a single tool-exchange', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Deploy now' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-deploy',
            toolName: 'deploy',
            input: { env: 'prod' },
          },
          {
            type: 'tool-approval-request',
            approvalId: 'appr-1',
            toolCallId: 'call-deploy',
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-approval-response',
            approvalId: 'appr-1',
            approved: true,
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-deploy',
            toolName: 'deploy',
            output: { type: 'text', value: 'deployed' },
          },
        ],
      },
    ];

    const exchanges = groupMessageExchanges(messages);

    expect(exchanges).toHaveLength(2);
    expect(exchanges[1].kind).toBe('tool-exchange');
    expect(exchanges[1].messages).toHaveLength(3);
  });

  it('keeps deferred provider-executed tool calls grouped with their later results', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Run programmatic analysis' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'ce-1',
            toolName: 'code_execution',
            input: { code: 'queryDb()' },
            providerExecuted: true,
          },
          {
            type: 'tool-call',
            toolCallId: 'client-1',
            toolName: 'queryDb',
            input: { sql: 'SELECT 1' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'client-1',
            toolName: 'queryDb',
            output: { type: 'text', value: '1' },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'ce-1',
            toolName: 'code_execution',
            output: { type: 'text', value: 'stdout: 1' },
          },
          { type: 'text', text: 'Done.' },
        ],
      },
    ];

    const exchanges = groupMessageExchanges(messages);
    expect(exchanges).toHaveLength(2);
    expect(exchanges[1].kind).toBe('tool-exchange');
    expect(exchanges[1].messages).toHaveLength(3);

    const split = splitMessages({
      messages,
      keepRecentExchanges: 1,
      keepCurrentTurn: false,
    });
    expect(split.older).toEqual([messages[0]]);
    expect(split.recent).toEqual(messages.slice(1));
  });
});

describe('splitMessages', () => {
  it('separates leading system and custom items and never splits mid-tool-exchange', () => {
    const systemMsg: ModelMessage = { role: 'system', content: 'Sys' };
    const customMsg: ModelMessage = {
      role: 'assistant',
      content: [{ type: 'custom', kind: 'openai.compaction' }],
    };
    const turn1: ModelMessage[] = [
      { role: 'user', content: 'Turn 1' },
      ...makeToolExchange('call-1', 'res-1'),
      { role: 'assistant', content: 'Done 1' },
    ];
    const turn2: ModelMessage[] = [
      { role: 'user', content: 'Turn 2' },
      ...makeToolExchange('call-2', 'res-2'),
    ];

    const messages = [systemMsg, customMsg, ...turn1, ...turn2];

    const result = splitMessages({
      messages,
      keepRecentExchanges: 1,
      keepCurrentTurn: true,
    });

    expect(result.system).toEqual([systemMsg]);
    expect(result.custom).toEqual([customMsg]);
    expect(result.older).toEqual(turn1);
    expect(result.recent).toEqual(turn2);
    expect([
      ...result.system,
      ...result.custom,
      ...result.older,
      ...result.recent,
    ]).toEqual(messages);
  });

  it('allows splitting inside the current turn when keepCurrentTurn is false', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Big task' },
      ...makeToolExchange('call-1', 'step 1'),
      ...makeToolExchange('call-2', 'step 2'),
    ];

    const result = splitMessages({
      messages,
      keepRecentExchanges: 1,
      keepCurrentTurn: false,
    });

    expect(result.older).toEqual(messages.slice(0, 3));
    expect(result.recent).toEqual(messages.slice(3));
  });

  it('ignores marked summary messages when locating the current user turn', () => {
    const summary = createSummaryMessage('Prior summary');
    const messages: ModelMessage[] = [
      summary,
      { role: 'assistant', content: 'Acknowledged' },
    ];

    const result = splitMessages({
      messages,
      keepRecentExchanges: 1,
      keepCurrentTurn: true,
    });

    expect(result.older).toEqual([summary]);
    expect(result.recent).toEqual([
      { role: 'assistant', content: 'Acknowledged' },
    ]);
  });

  it('splits by token budget while preserving atomic tool exchanges and custom fields', () => {
    const messages: EveStoredHistoryMessage[] = [
      { role: 'user', kind: 'user', content: 'Turn 1' },
      { role: 'assistant', content: 'Answer 1' },
      { role: 'user', kind: 'user', content: 'Turn 2' },
      ...makeToolExchange('call-2', 'x'.repeat(200)),
      { role: 'user', kind: 'user', content: 'Turn 3' },
      { role: 'assistant', content: 'Answer 3' },
    ];

    const countTokens = (slice: readonly EveStoredHistoryMessage[]) =>
      slice.reduce((sum, m) => sum + JSON.stringify(m.content).length, 0);

    const result = splitMessages({
      messages,
      maxRecentTokens: 100,
      countTokens,
      keepCurrentTurn: false,
    });

    // Turn 3 (user + assistant) fits within 100 chars; adding call-2 (200+ chars) would exceed.
    expect(result.recent).toEqual(messages.slice(-2));
    expect(result.older).toEqual(messages.slice(0, -2));
    expect(
      result.recent[0].role === 'user' ? result.recent[0].kind : undefined,
    ).toBe('user');
  });
});
