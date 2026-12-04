import type {
  SDKAssistantMessage,
  SDKMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, test } from 'vitest';
import { isClaudeCodeBuiltinToolName } from './claude-code-builtin-tools';
import { fromClaudeCodeHostToolName } from './claude-code-host-tools';
import { createClaudeCodeStreamPartTranslator } from './claude-code-stream-parts';

function createTranslator(options: { structuredOutput?: boolean } = {}) {
  return createClaudeCodeStreamPartTranslator({
    toToolName: claudeToolName =>
      fromClaudeCodeHostToolName(claudeToolName) ?? claudeToolName,
    isBuiltinTool: isClaudeCodeBuiltinToolName,
    structuredOutput: options.structuredOutput,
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
  } as SDKMessage;
}

function fromSubagent(message: SDKMessage): SDKMessage {
  return { ...message, parent_tool_use_id: 'toolu_9' } as SDKMessage;
}

const messageStart = streamEvent({
  type: 'message_start',
  message: { id: 'msg_1', usage: {} },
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
});
