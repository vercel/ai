import { Client } from '@modelcontextprotocol/sdk/client';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, test } from 'vitest';
import {
  createToolServer,
  HOST_TOOL_SERVER_NAME,
  HostToolResults,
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
