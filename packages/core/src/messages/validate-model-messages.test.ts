import type { ModelMessage } from '@ai-sdk/provider-utils-core';
import { describe, expect, it } from 'vitest';
import { validateModelMessages } from './validate-model-messages';

describe('validateModelMessages', () => {
  it('accepts a valid multi-turn conversation with tool calls and approvals', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'Check weather' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'weather',
            input: { city: 'NYC' },
          },
          {
            type: 'tool-approval-request',
            approvalId: 'appr-1',
            toolCallId: 'call-1',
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
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'weather',
            output: { type: 'text', value: '72F' },
          },
        ],
      },
      { role: 'assistant', content: 'It is 72F in NYC.' },
    ];

    const result = validateModelMessages({ messages });
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.messages).toEqual(messages);
      expect(result.issues).toEqual([]);
    }
  });

  it('reports orphaned tool results, missing tool results, and tool name mismatches', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Run tools' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'readFile',
            input: {},
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-unknown',
            toolName: 'readFile',
            output: { type: 'text', value: 'orphan' },
          },
        ],
      },
      { role: 'user', content: 'Continue without resolving call-1' },
    ];

    const result = validateModelMessages({ messages });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.issues.map(i => i.code)).toEqual([
        'orphaned-tool-result',
        'missing-tool-result',
      ]);
      expect(result.issues[0].toolCallId).toBe('call-unknown');
      expect(result.issues[1].toolCallId).toBe('call-1');
    }
  });

  it('reports empty messages and disallowed system messages', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: 'Sys' },
      { role: 'assistant', content: [] },
    ];

    const result = validateModelMessages({
      messages,
      allowSystemMessages: false,
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.issues.map(i => i.code)).toEqual([
        'system-message-disallowed',
        'empty-message',
      ]);
    }
  });

  it('checks pending tool call preservation and non-empty history against previousMessages', () => {
    const previousMessages: ModelMessage[] = [
      { role: 'user', content: 'Do work' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-pending',
            toolName: 'deploy',
            input: {},
          },
        ],
      },
    ];

    const droppedPending = validateModelMessages({
      messages: [{ role: 'user', content: 'Compacted summary only' }],
      previousMessages,
    });
    expect(droppedPending.valid).toBe(false);
    if (!droppedPending.valid) {
      expect(droppedPending.issues[0].code).toBe('pending-tool-call-changed');
      expect(droppedPending.issues[0].toolCallId).toBe('call-pending');
    }

    const emptied = validateModelMessages({
      messages: [],
      previousMessages,
    });
    expect(emptied.valid).toBe(false);
    if (!emptied.valid) {
      expect(emptied.issues.map(i => i.code)).toContain('empty-history');
    }
  });

  it('rejects orphaned provider-executed tool results in assistant messages', () => {
    const orphaned = validateModelMessages({
      messages: [
        { role: 'user', content: 'Search the web' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'srv-1',
              toolName: 'web_search',
              output: { type: 'text', value: 'results' },
            },
          ],
        },
      ],
    });
    expect(orphaned.valid).toBe(false);
    if (!orphaned.valid) {
      expect(orphaned.issues).toHaveLength(1);
      expect(orphaned.issues[0].code).toBe('orphaned-tool-result');
      expect(orphaned.issues[0].toolCallId).toBe('srv-1');
      expect(orphaned.issues[0].messageIndex).toBe(1);
      expect(orphaned.issues[0].partIndex).toBe(0);
    }

    const paired = validateModelMessages({
      messages: [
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
              output: { type: 'text', value: 'results' },
            },
          ],
        },
      ],
    });
    expect(paired.valid).toBe(true);
  });

  it('detects changes to a pending tool call input across rewrites', () => {
    const previousMessages: ModelMessage[] = [
      { role: 'user', content: 'Deploy' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-pending',
            toolName: 'deploy',
            input: { env: 'staging', flags: { dryRun: true, retries: 2 } },
          },
        ],
      },
    ];

    const sameInputDifferentKeyOrder = validateModelMessages({
      messages: [
        { role: 'user', content: 'Summary' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-pending',
              toolName: 'deploy',
              input: { flags: { retries: 2, dryRun: true }, env: 'staging' },
            },
          ],
        },
      ],
      previousMessages,
    });
    expect(sameInputDifferentKeyOrder.valid).toBe(true);

    const mutatedInput = validateModelMessages({
      messages: [
        { role: 'user', content: 'Summary' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-pending',
              toolName: 'deploy',
              input: {
                env: 'production',
                flags: { dryRun: false, retries: 2 },
              },
            },
          ],
        },
      ],
      previousMessages,
    });
    expect(mutatedInput.valid).toBe(false);
    if (!mutatedInput.valid) {
      expect(mutatedInput.issues).toHaveLength(1);
      expect(mutatedInput.issues[0].code).toBe('pending-tool-call-changed');
      expect(mutatedInput.issues[0].toolCallId).toBe('call-pending');
      expect(mutatedInput.issues[0].messageIndex).toBe(1);
    }
  });

  it('returns invalid-schema issues instead of throwing on malformed content parts', () => {
    const malformedAssistant = validateModelMessages({
      messages: [
        {
          role: 'assistant',
          content: [null],
        } as unknown as ModelMessage,
      ],
    });
    expect(malformedAssistant.valid).toBe(false);
    if (!malformedAssistant.valid) {
      expect(malformedAssistant.issues.map(i => i.code)).toEqual([
        'invalid-schema',
      ]);
    }

    const malformedTool = validateModelMessages({
      messages: [
        { role: 'user', content: 'Run tool' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'search',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [null],
        } as unknown as ModelMessage,
      ],
    });
    expect(malformedTool.valid).toBe(false);
    if (!malformedTool.valid) {
      expect(malformedTool.issues.map(i => i.code)).toEqual(['invalid-schema']);
    }
  });
});
