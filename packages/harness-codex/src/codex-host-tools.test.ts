import { describe, expect, test } from 'vitest';
import {
  createCodexDynamicTools,
  getCodexDynamicToolKey,
  toCodexToolResponse,
} from './codex-host-tools';
import type { CodexMcpCatalog } from './codex-mcp';

describe('createCodexDynamicTools', () => {
  test('omits deferLoading and namespace for eager tools when deferLoading is false or undefined', () => {
    const { tools, dynamicTools } = createCodexDynamicTools({
      tools: [
        {
          name: 'weather',
          description: 'Get weather',
          inputSchema: { type: 'object' },
        },
        {
          name: 'clock',
          description: 'Get time',
          inputSchema: { type: 'object' },
          deferLoading: false,
        },
      ],
    });

    expect(tools).toEqual([
      { name: 'weather', toolName: 'weather' },
      { name: 'clock', toolName: 'clock' },
    ]);
    expect(dynamicTools).toEqual([
      {
        type: 'function',
        name: 'weather',
        description: 'Get weather',
        inputSchema: { type: 'object' },
      },
      {
        type: 'function',
        name: 'clock',
        description: 'Get time',
        inputSchema: { type: 'object' },
      },
    ]);
    expect('deferLoading' in dynamicTools[0]).toBe(false);
    expect('deferLoading' in dynamicTools[1]).toBe(false);
  });

  test('wraps deferred host tools in host_tools namespace and deferred MCP tools in per-server namespaces', () => {
    const catalog: CodexMcpCatalog = {
      servers: [
        {
          name: 'docs',
          instructions: 'Documentation tools.',
          tools: [
            {
              name: 'search',
              description: 'Search docs',
              inputSchema: { type: 'object' },
            },
          ],
        },
        {
          name: 'my.server',
          tools: [
            {
              name: 'query',
              description: 'Run query',
              inputSchema: { type: 'object' },
            },
          ],
        },
      ],
    };

    const { tools, dynamicTools } = createCodexDynamicTools({
      tools: [
        {
          name: 'eager_host',
          description: 'Eager host tool',
          inputSchema: { type: 'object' },
        },
        {
          name: 'deferred_host',
          description: 'Deferred host tool',
          inputSchema: { type: 'object' },
          deferLoading: true,
        },
        {
          name: 'mcp__docs__search',
          description: 'Search docs',
          inputSchema: { type: 'object' },
          deferLoading: true,
        },
        {
          name: 'mcp__my.server__query',
          description: 'Run query',
          inputSchema: { type: 'object' },
          deferLoading: true,
        },
      ],
      catalog,
    });

    expect(tools).toEqual([
      { name: 'eager_host', toolName: 'eager_host' },
      {
        name: 'deferred_host',
        namespace: 'host_tools',
        toolName: 'deferred_host',
      },
      {
        name: 'search',
        namespace: 'mcp_docs',
        toolName: 'mcp__docs__search',
      },
      {
        name: 'query',
        namespace: expect.stringMatching(/^ai_sdk_ns_[0-9a-f]{16}$/),
        toolName: 'mcp__my.server__query',
      },
    ]);
    expect(dynamicTools).toEqual([
      {
        type: 'function',
        name: 'eager_host',
        description: 'Eager host tool',
        inputSchema: { type: 'object' },
      },
      {
        type: 'namespace',
        name: 'host_tools',
        description: 'Deferred host tools.',
        tools: [
          {
            type: 'function',
            name: 'deferred_host',
            description: 'Deferred host tool',
            inputSchema: { type: 'object' },
            deferLoading: true,
          },
        ],
      },
      {
        type: 'namespace',
        name: 'mcp_docs',
        description: 'Documentation tools.',
        tools: [
          {
            type: 'function',
            name: 'search',
            description: 'Search docs',
            inputSchema: { type: 'object' },
            deferLoading: true,
          },
        ],
      },
      {
        type: 'namespace',
        name: expect.stringMatching(/^ai_sdk_ns_[0-9a-f]{16}$/),
        description: "Tools from MCP server 'my.server'.",
        tools: [
          {
            type: 'function',
            name: 'query',
            description: 'Run query',
            inputSchema: { type: 'object' },
            deferLoading: true,
          },
        ],
      },
    ]);

    expect(getCodexDynamicToolKey({ name: 'eager_host' })).toBe('eager_host');
    expect(
      getCodexDynamicToolKey({ namespace: 'mcp_docs', name: 'search' }),
    ).toBe('mcp_docs:search');
  });

  test('truncates MCP namespace descriptions exceeding 1024 characters', () => {
    const longInstructions = 'a'.repeat(1500);
    const { dynamicTools } = createCodexDynamicTools({
      tools: [
        {
          name: 'mcp__context7__query-docs',
          description: 'Query docs',
          inputSchema: { type: 'object' },
          deferLoading: true,
        },
      ],
      catalog: {
        servers: [
          {
            name: 'context7',
            instructions: longInstructions,
            tools: [
              {
                name: 'query-docs',
                description: 'Query docs',
                inputSchema: { type: 'object' },
              },
            ],
          },
        ],
      },
    });

    const ns = dynamicTools[0];
    expect(ns.type).toBe('namespace');
    expect(ns.description.length).toBe(1024);
    expect(ns.description.endsWith('...')).toBe(true);
  });

  test('does not split surrogate pairs when truncating MCP namespace descriptions', () => {
    const instructions = `${'a'.repeat(1018)}😀${'b'.repeat(20)}`;
    const { dynamicTools } = createCodexDynamicTools({
      tools: [
        {
          name: 'mcp__emoji__search',
          description: 'Search',
          inputSchema: { type: 'object' },
          deferLoading: true,
        },
      ],
      catalog: {
        servers: [
          {
            name: 'emoji',
            instructions,
            tools: [
              {
                name: 'search',
                description: 'Search',
                inputSchema: { type: 'object' },
              },
            ],
          },
        ],
      },
    });

    const ns = dynamicTools[0];
    expect(ns.type).toBe('namespace');
    expect(ns.description).toBe(`${'a'.repeat(1018)}...`);
    expect(ns.description.isWellFormed()).toBe(true);
    expect(Buffer.byteLength(ns.description, 'utf8')).toBeLessThanOrEqual(1024);
  });
});

describe('toCodexToolResponse', () => {
  test('converts Uint8Array image file payloads in modelOutput to inputImage items', () => {
    expect(
      toCodexToolResponse({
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
      }),
    ).toEqual({
      contentItems: [
        { type: 'inputText', text: 'marker-1' },
        {
          type: 'inputImage',
          imageUrl: 'data:image/png;base64,iVBORw==',
        },
      ],
      success: true,
    });
  });
});
