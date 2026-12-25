import type { ModelMessage } from '@ai-sdk/provider-utils';
import { expect, it } from 'vitest';
import { validateModelMessages } from '../messages/validate-model-messages';
import { pruneMessages } from './prune-messages';

it.each(['before-last-message', 'before-last-1-messages'] as const)(
  'preserves pending parallel calls across a %s cutoff',
  (toolCalls) => {
    const messages: ModelMessage[] = [
      {
        role: 'assistant',
        content: ['done', 'pending', 'last'].map((toolCallId) => ({
          type: 'tool-call' as const,
          toolCallId,
          toolName: 'lookup',
          input: { key: toolCallId },
        })),
      },
      ...['done', 'last'].map((toolCallId) => ({
        role: 'tool' as const,
        content: [
          {
            type: 'tool-result' as const,
            toolCallId,
            toolName: 'lookup',
            output: { type: 'text' as const, value: 'ok' },
          },
        ],
      })),
    ];

    expect(validateModelMessages({ messages }).valid).toBe(true);
    const pruned = pruneMessages({ messages, toolCalls });
    expect(
      validateModelMessages({ messages: pruned, previousMessages: messages }),
    ).toMatchObject({ valid: true });
    expect(pruned).toEqual([
      { role: 'assistant', content: messages[0].content.slice(1) },
      messages[2],
    ]);
  },
);

it('keeps pending approvals but prunes provider calls outside the window', () => {
  const messages: ModelMessage[] = [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'server',
          toolName: 'lookup',
          input: {},
          providerExecuted: true,
        },
        {
          type: 'tool-call',
          toolCallId: 'pending',
          toolName: 'lookup',
          input: {},
        },
        {
          type: 'tool-approval-request',
          approvalId: 'approve',
          toolCallId: 'pending',
        },
        {
          type: 'tool-call',
          toolCallId: 'done',
          toolName: 'lookup',
          input: {},
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-approval-response',
          approvalId: 'approve',
          approved: true,
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolName: 'lookup',
          toolCallId: 'done',
          output: { type: 'text', value: 'ok' },
        },
      ],
    },
  ];
  expect(validateModelMessages({ messages }).valid).toBe(true);
  const pruned = pruneMessages({
    messages,
    toolCalls: [{ type: 'before-last-message', tools: ['lookup'] }],
  });
  expect(pruned).toEqual([
    { role: 'assistant', content: messages[0].content.slice(1) },
    ...messages.slice(1),
  ]);
  expect(
    validateModelMessages({ messages: pruned, previousMessages: messages })
      .valid,
  ).toBe(true);
  expect(pruneMessages({ messages, toolCalls: 'all' })).toEqual([]);
  expect(
    pruneMessages({ messages, toolCalls: 'before-last-0-messages' }),
  ).toEqual([]);
});
