import { Client } from '@modelcontextprotocol/sdk/client';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, test } from 'vitest';
import {
  createToolServer,
  getClaudeCodeToolOptions,
  getEndTurnHostToolNames,
  HOST_TOOL_SERVER_NAME,
  HostToolResults,
  toCallToolResult,
} from './claude-code-host-tools';

async function listServerTools(
  tools: Parameters<typeof createToolServer>[0]['tools'],
) {
  const server = createToolServer({
    name: HOST_TOOL_SERVER_NAME,
    tools,
    results: new HostToolResults(),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });

  await Promise.all([
    server.instance.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  try {
    return await client.listTools();
  } finally {
    await Promise.all([client.close(), server.instance.close()]);
  }
}

describe('createToolServer', () => {
  test('marks tools as alwaysLoad unless deferLoading is true', async () => {
    const result = await listServerTools([
      {
        name: 'eagerDefault',
        description: 'Loaded eagerly by default.',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
        },
      },
      {
        name: 'eagerExplicit',
        description: 'Explicitly loaded eagerly.',
        deferLoading: false,
      },
      {
        name: 'deferredTool',
        description: 'Deferred behind ToolSearch.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
        deferLoading: true,
      },
    ]);

    expect(result.tools).toEqual([
      {
        name: 'eagerDefault',
        description: 'Loaded eagerly by default.',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
        },
        _meta: { 'anthropic/alwaysLoad': true },
      },
      {
        name: 'eagerExplicit',
        description: 'Explicitly loaded eagerly.',
        inputSchema: { type: 'object' },
        _meta: { 'anthropic/alwaysLoad': true },
      },
      {
        name: 'deferredTool',
        description: 'Deferred behind ToolSearch.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
      },
    ]);
  });
});

describe('toCallToolResult', () => {
  test('describes an interrupted call without partial output', () => {
    expect(
      toCallToolResult({ output: { type: 'interrupted', retryable: false } }),
    ).toEqual({
      content: [{ type: 'text', text: 'The tool call was interrupted.' }],
      isError: true,
    });
  });

  test('includes raw partial output on an interrupted call', () => {
    expect(
      toCallToolResult({
        output: {
          type: 'interrupted',
          retryable: false,
          partial: { raw: { step: 2, status: 'uploading' } },
        },
      }),
    ).toEqual({
      content: [
        {
          type: 'text',
          text: 'The tool call was interrupted. Last partial output:',
        },
        { type: 'text', text: '{"step":2,"status":"uploading"}' },
      ],
      isError: true,
    });
  });

  test('includes modelOutput from partial output on an interrupted call', () => {
    expect(
      toCallToolResult({
        output: {
          type: 'interrupted',
          retryable: false,
          partial: {
            raw: { ignored: true },
            modelOutput: {
              type: 'content',
              value: [
                { type: 'text', text: 'Partial preview' },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: { type: 'data', data: 'base64data' },
                },
              ],
            },
          },
        },
      }),
    ).toEqual({
      content: [
        {
          type: 'text',
          text: 'The tool call was interrupted. Last partial output:',
        },
        { type: 'text', text: 'Partial preview' },
        { type: 'image', data: 'base64data', mimeType: 'image/png' },
      ],
      isError: true,
    });
  });

  test('converts Uint8Array image file payloads in modelOutput to base64 image blocks', () => {
    expect(
      toCallToolResult({
        output: {
          type: 'result',
          value: {
            raw: { status: 'ready' },
            modelOutput: {
              type: 'content',
              value: [
                { type: 'text', text: 'marker-1' },
                {
                  type: 'file',
                  mediaType: 'image/png',
                  data: {
                    type: 'data',
                    data: new Uint8Array([137, 80, 78, 71]),
                  },
                },
              ],
            },
          },
        },
      }),
    ).toEqual({
      content: [
        { type: 'text', text: 'marker-1' },
        { type: 'image', data: 'iVBORw==', mimeType: 'image/png' },
      ],
      isError: false,
    });
  });

  test('attaches _meta claude/endTurn only on successful results when endTurn is true', () => {
    expect(
      toCallToolResult({
        output: { type: 'result', value: { raw: { handedOff: true } } },
        endTurn: true,
      }),
    ).toEqual({
      content: [{ type: 'text', text: '{"handedOff":true}' }],
      isError: false,
      _meta: { 'claude/endTurn': true },
    });

    expect(
      toCallToolResult({
        output: { type: 'result', value: { raw: { handedOff: true } } },
        endTurn: false,
      }),
    ).toEqual({
      content: [{ type: 'text', text: '{"handedOff":true}' }],
      isError: false,
    });

    expect(
      toCallToolResult({
        output: {
          type: 'result',
          value: { raw: { error: 'boom' }, isError: true },
        },
        endTurn: true,
      }),
    ).toEqual({
      content: [{ type: 'text', text: '{"error":"boom"}' }],
      isError: true,
    });

    expect(
      toCallToolResult({
        output: { type: 'error', error: { message: 'failed' } },
        endTurn: true,
      }),
    ).toEqual({
      content: [{ type: 'text', text: 'failed' }],
      isError: true,
    });

    expect(
      toCallToolResult({
        output: { type: 'denied', reason: 'not allowed' },
        endTurn: true,
      }),
    ).toEqual({
      content: [{ type: 'text', text: 'not allowed' }],
      isError: true,
    });

    expect(
      toCallToolResult({
        output: { type: 'interrupted', retryable: false },
        endTurn: true,
      }),
    ).toEqual({
      content: [{ type: 'text', text: 'The tool call was interrupted.' }],
      isError: true,
    });
  });
});

describe('getClaudeCodeToolOptions', () => {
  test('reads endTurn from providerOptions.claudeCode', () => {
    expect(
      getClaudeCodeToolOptions({
        tool: {
          name: 'handoff',
          providerOptions: { claudeCode: { endTurn: true } },
        },
      }),
    ).toEqual({ endTurn: true });

    expect(
      getClaudeCodeToolOptions({
        tool: {
          name: 'normal',
          providerOptions: { claudeCode: { endTurn: false } },
        },
      }),
    ).toEqual({ endTurn: false });

    expect(getClaudeCodeToolOptions({ tool: { name: 'plain' } })).toEqual({
      endTurn: false,
    });
  });

  test('collects end-turn host tool names', () => {
    const names = getEndTurnHostToolNames({
      tools: [
        { name: 'a', providerOptions: { claudeCode: { endTurn: true } } },
        { name: 'b', providerOptions: { claudeCode: { endTurn: false } } },
        { name: 'c' },
      ],
    });
    expect([...names]).toEqual(['a']);
  });
});
