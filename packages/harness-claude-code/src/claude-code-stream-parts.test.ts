import type {
  SDKAssistantMessage,
  SDKMessage,
  SDKRateLimitInfo,
} from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, test } from 'vitest';
import { isClaudeCodeBuiltinToolName } from './claude-code-builtin-tools';
import { fromClaudeCodeHostToolName } from './claude-code-host-tools';
import {
  ClaudeCodeStreamOutputLimitError,
  ClaudeCodeStructuredOutputLimitError,
  createClaudeCodeStreamPartTranslator,
} from './claude-code-stream-parts';

function createTranslator(
  options: { structuredOutput?: boolean; maxHeldBackTextBytes?: number } = {},
) {
  return createClaudeCodeStreamPartTranslator({
    toToolName: claudeToolName =>
      fromClaudeCodeHostToolName(claudeToolName) ?? claudeToolName,
    isBuiltinTool: isClaudeCodeBuiltinToolName,
    structuredOutput: options.structuredOutput,
    maxHeldBackTextBytes: options.maxHeldBackTextBytes,
  });
}

function streamEvent(event: unknown): SDKMessage {
  return {
    type: 'stream_event',
    event,
    parent_tool_use_id: null,
    uuid: '00000000-0000-4000-8000-000000000000',
    session_id: 'session-1',
  } as SDKMessage;
}

function assistant(content: unknown[]): SDKMessage {
  return {
    type: 'assistant',
    message: { id: 'msg_1', content } as SDKAssistantMessage['message'],
    parent_tool_use_id: null,
    uuid: '00000000-0000-4000-8000-000000000000',
    session_id: 'session-1',
  };
}

function fromSubagent(message: SDKMessage): SDKMessage {
  return { ...message, parent_tool_use_id: 'toolu_9' } as SDKMessage;
}

const messageStart = streamEvent({
  type: 'message_start',
  message: { id: 'msg_1', usage: {} },
});

const textBlockStart = (index: number) =>
  streamEvent({
    type: 'content_block_start',
    index,
    content_block: { type: 'text', text: '' },
  });

const textDelta = (options: { index: number; text: string }) =>
  streamEvent({
    type: 'content_block_delta',
    index: options.index,
    delta: { type: 'text_delta', text: options.text },
  });

describe('createClaudeCodeStreamPartTranslator', () => {
  test('streams text and reasoning blocks', () => {
    const translator = createTranslator();
    const parts = [
      messageStart,
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '' },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'Plan.' },
      }),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'text', text: '' },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'text_delta', text: 'Hello' },
      }),
      streamEvent({ type: 'content_block_stop', index: 1 }),
    ].flatMap(message => translator.translate(message));

    expect(parts).toMatchInlineSnapshot(`
      [
        {
          "id": "msg_1:0",
          "type": "reasoning-start",
        },
        {
          "delta": "Plan.",
          "id": "msg_1:0",
          "type": "reasoning-delta",
        },
        {
          "id": "msg_1:0",
          "type": "reasoning-end",
        },
        {
          "id": "msg_1:1",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "msg_1:1",
          "type": "text-delta",
        },
        {
          "id": "msg_1:1",
          "type": "text-end",
        },
      ]
    `);
  });

  test('ends a tool input before its call when Claude Code reports the call first', () => {
    const translator = createTranslator();
    const parts = [
      messageStart,
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'mcp__harness__weather',
          input: {},
        },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: '{"city":"Paris"}' },
      }),
      assistant([
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'mcp__harness__weather',
          input: { city: 'Paris' },
        },
      ]),
      streamEvent({ type: 'content_block_stop', index: 0 }),
    ].flatMap(message => translator.translate(message));

    expect(parts).toMatchInlineSnapshot(`
      [
        {
          "id": "toolu_1",
          "toolName": "weather",
          "type": "tool-input-start",
        },
        {
          "delta": "{"city":"Paris"}",
          "id": "toolu_1",
          "type": "tool-input-delta",
        },
        {
          "id": "toolu_1",
          "type": "tool-input-end",
        },
        {
          "input": "{"city":"Paris"}",
          "toolCallId": "toolu_1",
          "toolName": "weather",
          "type": "tool-call",
        },
      ]
    `);
  });

  test('marks built-in tool calls as executed by the harness', () => {
    const translator = createTranslator();

    expect(
      translator.translate(
        assistant([
          {
            type: 'tool_use',
            id: 'toolu_2',
            name: 'Bash',
            input: { command: 'ls' },
          },
        ]),
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "harnessExecuted": true,
          "input": "{"command":"ls"}",
          "toolCallId": "toolu_2",
          "toolName": "Bash",
          "type": "tool-call",
        },
      ]
    `);
  });

  test('turns the structured output call into text and drops the text before it', () => {
    const translator = createTranslator({ structuredOutput: true });
    const parts = [
      messageStart,
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Here is the recipe.' },
      }),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'StructuredOutput',
          input: {},
        },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '{"name": ' },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '"Pancakes"}' },
      }),
      assistant([
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'StructuredOutput',
          input: { name: 'Pancakes' },
        },
      ]),
      streamEvent({ type: 'content_block_stop', index: 1 }),
      streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
      }),
      streamEvent({ type: 'message_stop' }),
    ].flatMap(message => translator.translate(message));

    expect(parts).toMatchInlineSnapshot(`
      [
        {
          "id": "msg_1:1",
          "type": "text-start",
        },
        {
          "delta": "{"name": ",
          "id": "msg_1:1",
          "type": "text-delta",
        },
        {
          "delta": ""Pancakes"}",
          "id": "msg_1:1",
          "type": "text-delta",
        },
        {
          "id": "msg_1:1",
          "type": "text-end",
        },
      ]
    `);
  });

  test('keeps the text that ends a message without a tool call when structured output is on', () => {
    const translator = createTranslator({ structuredOutput: true });
    const parts = [
      messageStart,
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: '{"name": "Pancakes"}' },
      }),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'end_turn' },
      }),
      streamEvent({ type: 'message_stop' }),
    ].flatMap(message => translator.translate(message));

    expect(parts).toMatchInlineSnapshot(`
      [
        {
          "id": "msg_1:0",
          "type": "text-start",
        },
        {
          "delta": "{"name": "Pancakes"}",
          "id": "msg_1:0",
          "type": "text-delta",
        },
        {
          "id": "msg_1:0",
          "type": "text-end",
        },
      ]
    `);
  });

  test('drops the text of a message that calls a tool when structured output is on', () => {
    const translator = createTranslator({ structuredOutput: true });
    const parts = [
      messageStart,
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Let me check.' },
      }),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      assistant([
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'Bash',
          input: { command: 'ls' },
        },
      ]),
      streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
      }),
      streamEvent({ type: 'message_stop' }),
    ].flatMap(message => translator.translate(message));

    expect(parts.map(part => part.type)).toEqual(['tool-call']);
  });

  test('fails once the text it holds back for a structured output exceeds its budget', () => {
    const translator = createTranslator({
      structuredOutput: true,
      maxHeldBackTextBytes: 64,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));

    /* Six deltas of ten bytes each fit into the budget. */
    for (let delta = 0; delta < 6; delta++) {
      expect(
        translator.translate(textDelta({ index: 0, text: '0123456789' })),
      ).toEqual([]);
    }
    expect(() =>
      translator.translate(textDelta({ index: 0, text: '0123456789' })),
    ).toThrow(ClaudeCodeStructuredOutputLimitError);
  });

  test('counts the bytes of the held-back text', () => {
    const translator = createTranslator({
      structuredOutput: true,
      maxHeldBackTextBytes: 5,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));

    /* Each delta is one character but two bytes. */
    expect(translator.translate(textDelta({ index: 0, text: 'é' }))).toEqual(
      [],
    );
    expect(translator.translate(textDelta({ index: 0, text: 'é' }))).toEqual(
      [],
    );
    expect(() =>
      translator.translate(textDelta({ index: 0, text: 'é' })),
    ).toThrow(ClaudeCodeStructuredOutputLimitError);
  });

  test('measures a delta whose text is not a string instead of failing', () => {
    const translator = createTranslator({
      structuredOutput: true,
      maxHeldBackTextBytes: 5,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));

    /* A malformed message can carry a text of another type. */
    expect(
      translator.translate(
        streamEvent({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 12.5 },
        }),
      ),
    ).toEqual([]);
    expect(() =>
      translator.translate(textDelta({ index: 0, text: 'é' })),
    ).toThrow(ClaudeCodeStructuredOutputLimitError);
  });

  test('applies the held-back text budget across the blocks of a message', () => {
    const translator = createTranslator({
      structuredOutput: true,
      maxHeldBackTextBytes: 64,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));
    translator.translate(textBlockStart(1));

    expect(
      translator.translate(
        textDelta({ index: 0, text: '0123456789'.repeat(4) }),
      ),
    ).toEqual([]);
    expect(
      translator.translate(
        textDelta({ index: 1, text: '0123456789'.repeat(2) }),
      ),
    ).toEqual([]);
    expect(() =>
      translator.translate(textDelta({ index: 1, text: '0123456789' })),
    ).toThrow(ClaudeCodeStructuredOutputLimitError);
  });

  test('releases the held-back text budget when a block drops the text', () => {
    const translator = createTranslator({
      structuredOutput: true,
      maxHeldBackTextBytes: 64,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));
    translator.translate(textDelta({ index: 0, text: '0123456789'.repeat(6) }));

    /* A tool call block drops the text held back so far. */
    translator.translate(
      streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'Bash',
          input: {},
        },
      }),
    );
    translator.translate(textBlockStart(2));

    expect(
      translator.translate(
        textDelta({ index: 2, text: '0123456789'.repeat(6) }),
      ),
    ).toEqual([]);
  });

  test('fails once a message holds back more text blocks than it may have open', () => {
    const translator = createTranslator({ structuredOutput: true });
    translator.translate(messageStart);
    /* A block that starts again at its index keeps its held-back entry. */
    translator.translate(textBlockStart(0));
    translator.translate(streamEvent({ type: 'content_block_stop', index: 0 }));
    translator.translate(textBlockStart(0));
    translator.translate(streamEvent({ type: 'content_block_stop', index: 0 }));

    /* Empty blocks add no text, but each one is a held-back entry. */
    for (let index = 1; index < 1024; index++) {
      translator.translate(textBlockStart(index));
      translator.translate(streamEvent({ type: 'content_block_stop', index }));
    }
    expect(() => translator.translate(textBlockStart(1024))).toThrow(
      ClaudeCodeStructuredOutputLimitError,
    );
  });

  test('keeps a structured output far below the budget', () => {
    const translator = createTranslator({ structuredOutput: true });
    const parts = [
      messageStart,
      textBlockStart(0),
      /* Half a megabyte of text in total, larger than a realistic answer. */
      ...Array.from({ length: 8 }, () =>
        textDelta({ index: 0, text: '0123456789abcdef'.repeat(4096) }),
      ),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'StructuredOutput',
          input: {},
        },
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '{"name":"x"}' },
      }),
      streamEvent({ type: 'content_block_stop', index: 1 }),
      streamEvent({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
      }),
      streamEvent({ type: 'message_stop' }),
    ].flatMap(message => translator.translate(message));

    expect(parts).toEqual([
      { type: 'text-start', id: 'msg_1:1' },
      { type: 'text-delta', id: 'msg_1:1', delta: '{"name":"x"}' },
      { type: 'text-end', id: 'msg_1:1' },
    ]);
  });

  test('does not hold back or bound text without structured output', () => {
    const translator = createTranslator({ maxHeldBackTextBytes: 1 });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));

    expect(
      translator.translate(textDelta({ index: 0, text: 'Hello' })),
    ).toEqual([{ type: 'text-delta', id: 'msg_1:0', delta: 'Hello' }]);
  });

  test('forgets the tool call of a block that a new block replaces at its index', () => {
    const translator = createTranslator();
    const parts = [
      messageStart,
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'Bash',
          input: {},
        },
      }),
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: {
          type: 'tool_use',
          id: 'toolu_2',
          name: 'Bash',
          input: {},
        },
      }),
      assistant([
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'Bash',
          input: { command: 'ls' },
        },
      ]),
    ].flatMap(message => translator.translate(message));

    /* The replaced call gets no tool input end, only its reported call. */
    expect(
      parts.map(part =>
        `${part.type} ${'toolCallId' in part ? part.toolCallId : 'id' in part ? part.id : ''}`.trim(),
      ),
    ).toEqual([
      'tool-input-start toolu_1',
      'tool-input-start toolu_2',
      'tool-call toolu_1',
    ]);
  });

  test('skips the messages of subagents', () => {
    const translator = createTranslator();

    expect([
      ...translator.translate(
        fromSubagent(
          streamEvent({ type: 'message_start', message: { id: 'msg_sub' } }),
        ),
      ),
      ...translator.translate(
        fromSubagent(
          assistant([
            { type: 'tool_use', id: 'toolu_sub', name: 'Bash', input: {} },
          ]),
        ),
      ),
    ]).toEqual([]);
  });

  test('throws ClaudeCodeStreamOutputLimitError when emitted text deltas exceed maxEmittedDeltaBytes', () => {
    const translator = createClaudeCodeStreamPartTranslator({
      toToolName: name => name,
      isBuiltinTool: () => false,
      maxEmittedDeltaBytes: 10,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));

    expect(
      translator.translate(textDelta({ index: 0, text: '12345' })),
    ).toEqual([{ type: 'text-delta', id: 'msg_1:0', delta: '12345' }]);
    expect(() =>
      translator.translate(textDelta({ index: 0, text: '678901' })),
    ).toThrow(ClaudeCodeStreamOutputLimitError);
  });

  test('throws ClaudeCodeStreamOutputLimitError when empty deltas flood beyond maxEmittedDeltaCount', () => {
    const translator = createClaudeCodeStreamPartTranslator({
      toToolName: name => name,
      isBuiltinTool: () => false,
      maxEmittedDeltaCount: 3,
    });
    translator.translate(messageStart);
    translator.translate(textBlockStart(0));

    expect(translator.translate(textDelta({ index: 0, text: '' }))).toEqual([
      { type: 'text-delta', id: 'msg_1:0', delta: '' },
    ]);
    translator.translate(textDelta({ index: 0, text: '' }));
    translator.translate(textDelta({ index: 0, text: '' }));
    expect(() =>
      translator.translate(textDelta({ index: 0, text: '' })),
    ).toThrow(ClaudeCodeStreamOutputLimitError);
  });

  test('emits minimal raw stream parts for system init and status messages', () => {
    const translator = createTranslator();
    const messages = [
      {
        type: 'system',
        subtype: 'init',
        session_id: 'session-1',
        permissionMode: 'auto',
        cwd: '/work',
        model: 'claude-sonnet-5-5',
        tools: ['Bash'],
      } as SDKMessage,
      {
        type: 'system',
        subtype: 'status',
        session_id: 'session-1',
        status: null,
        permissionMode: 'default',
      } as SDKMessage,
      {
        type: 'system',
        subtype: 'status',
        session_id: 'session-1',
        status: 'compacting',
      } as SDKMessage,
    ];
    expect(messages.flatMap(message => translator.translate(message))).toEqual([
      {
        type: 'raw',
        rawValue: {
          type: 'system',
          subtype: 'init',
          permissionMode: 'auto',
        },
      },
      {
        type: 'raw',
        rawValue: {
          type: 'system',
          subtype: 'status',
          permissionMode: 'default',
        },
      },
      {
        type: 'raw',
        rawValue: {
          type: 'system',
          subtype: 'status',
        },
      },
    ]);
  });

  test('emits raw stream parts for system task_progress messages', () => {
    const translator = createTranslator();
    const taskProgress: SDKMessage = {
      type: 'system',
      subtype: 'task_progress',
      task_id: 'task_1',
      description: 'Searching codebase',
      summary: 'Checked 3 files',
      usage: { total_tokens: 100, tool_uses: 2, duration_ms: 500 },
      uuid: '00000000-0000-4000-8000-000000000000',
      session_id: 'session-1',
    };

    expect(translator.translate(taskProgress)).toEqual([
      {
        type: 'raw',
        rawValue: taskProgress,
      },
    ]);
  });

  test('forwards subagent messages as raw stream parts when forwardSubagentText is true', () => {
    const translator = createClaudeCodeStreamPartTranslator({
      toToolName: name => name,
      isBuiltinTool: () => false,
      forwardSubagentText: true,
    });
    const subagentMessage = fromSubagent(
      assistant([{ type: 'text', text: 'Subagent note.' }]),
    );

    expect(translator.translate(subagentMessage)).toEqual([
      {
        type: 'raw',
        rawValue: subagentMessage,
      },
    ]);
  });

  test('attaches optional harnessMetadata to toolCall stream parts', () => {
    const translator = createTranslator();
    const harnessMetadata = {
      claudeCode: { parentToolUseId: 'toolu_parent_1' },
    };

    expect(
      translator.toolCall({
        toolCallId: 'toolu_sub_1',
        claudeToolName: 'mcp__harness__weather',
        input: { city: 'Oslo' },
        harnessMetadata,
      }),
    ).toEqual({
      type: 'tool-call',
      toolCallId: 'toolu_sub_1',
      toolName: 'weather',
      input: '{"city":"Oslo"}',
      harnessMetadata,
    });

    expect(
      translator.toolCall({
        toolCallId: 'toolu_top_1',
        claudeToolName: 'mcp__harness__weather',
        input: { city: 'Oslo' },
      }),
    ).toEqual({
      type: 'tool-call',
      toolCallId: 'toolu_top_1',
      toolName: 'weather',
      input: '{"city":"Oslo"}',
    });
  });

  test.each<SDKRateLimitInfo>([
    {
      status: 'rejected',
      resetsAt: 1798300800,
      rateLimitType: 'five_hour',
    },
    { status: 'rejected' },
    {
      status: 'allowed_warning',
      utilization: 0.85,
      rateLimitType: 'seven_day',
    },
    { status: 'allowed' },
  ])(
    'forwards rate_limit_event messages as raw stream parts (%j)',
    rateLimitInfo => {
      const translator = createTranslator();
      const event: SDKMessage = {
        type: 'rate_limit_event',
        rate_limit_info: rateLimitInfo,
        uuid: '00000000-0000-4000-8000-000000000001',
        session_id: 'session-1',
      };

      expect(translator.translate(event)).toEqual([
        {
          type: 'raw',
          rawValue: event,
        },
      ]);
    },
  );

  test('preserves extra metadata on rate_limit_event messages', () => {
    const translator = createTranslator();
    const event: Extract<SDKMessage, { type: 'rate_limit_event' }> & {
      additional_metadata: { preserve: boolean };
    } = {
      type: 'rate_limit_event',
      rate_limit_info: {
        status: 'allowed_warning',
        resetsAt: 1798300800,
        rateLimitType: 'five_hour',
      },
      uuid: '00000000-0000-4000-8000-000000000002',
      session_id: 'session-1',
      additional_metadata: { preserve: true },
    };

    expect(translator.translate(event)).toEqual([
      {
        type: 'raw',
        rawValue: event,
      },
    ]);
  });
});
