import type * as McpTransportModule from './mcp-transport';
import type { MCPTransport } from './mcp-transport';
import type { Tool } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import { MCPClientError } from '../error/mcp-client-error';
import { createMCPClient } from './mcp-client';
import { MockMCPTransport } from './mock-mcp-transport';
import {
  ElicitationRequestSchema,
  LATEST_LEGACY_PROTOCOL_VERSION,
  LATEST_PROTOCOL_VERSION,
  type CallToolResult,
  type CompleteResult,
  type ListResourceTemplatesResult,
  type ListResourcesResult,
  type ReadResourceResult,
  type ListPromptsResult,
  type GetPromptResult,
  type Configuration,
  type InitializeResult,
  type McpToolAnnotations,
} from './types';
import type {
  JSONRPCError,
  JSONRPCMessage,
  JSONRPCRequest,
} from './json-rpc-message';
import {
  beforeEach,
  afterEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';

const createMockTransport = vi.fn(config => new MockMCPTransport(config));

class GetterOnlyProtocolVersionTransport implements MCPTransport {
  private readonly transport: MockMCPTransport;
  private negotiatedProtocolVersion?: string;

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  constructor(protocolVersion: string) {
    this.transport = new MockMCPTransport({
      initializeResult: {
        protocolVersion,
        serverInfo: { name: 'mock-mcp-server', version: '1.0.0' },
        capabilities: { tools: {} },
      },
    });
  }

  get protocolVersion(): string | undefined {
    return this.negotiatedProtocolVersion;
  }

  setProtocolVersion(version: string): void {
    this.negotiatedProtocolVersion = version;
  }

  async start(): Promise<void> {
    await this.transport.start();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.transport.onmessage = this.onmessage;
    this.transport.onclose = this.onclose;
    this.transport.onerror = this.onerror;
    await this.transport.send(message);
  }

  async close(): Promise<void> {
    await this.transport.close();
  }
}

class ProtocolDiscoveryTransport implements MCPTransport {
  readonly supportsProtocolVersionDiscovery = true;
  readonly sentMessages: JSONRPCMessage[] = [];
  readonly sentSignals = new Map<string | number, AbortSignal | undefined>();
  sendsCancellationNotification?: boolean;
  protocolVersion?: string;

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  constructor(
    private readonly discoveryBehavior:
      | 'modern'
      | 'legacy'
      | 'silent'
      | 'unsupported' = 'modern',
    private readonly includeToolListResultType = true,
    private readonly discoveryError: JSONRPCError['error'] = {
      code: -32022,
      message: 'Unsupported protocol version',
      data: {
        requested: LATEST_PROTOCOL_VERSION,
        supported: ['2099-01-01'],
      },
    },
  ) {}

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.onclose?.();
  }

  setProtocolVersion(version: string): void {
    this.protocolVersion = version;
  }

  async send(
    message: JSONRPCMessage,
    options?: { signal?: AbortSignal },
  ): Promise<void> {
    this.sentMessages.push(message);
    if ('method' in message && 'id' in message) {
      this.sentSignals.set(message.id, options?.signal);
    }

    if (!('method' in message) || !('id' in message)) {
      return;
    }

    if (message.method === 'server/discover') {
      if (this.discoveryBehavior === 'silent') {
        return;
      }

      if (this.discoveryBehavior === 'legacy') {
        this.onmessage?.({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32601, message: 'Method not found' },
        });
        return;
      }

      if (this.discoveryBehavior === 'unsupported') {
        this.onmessage?.({
          jsonrpc: '2.0',
          id: message.id,
          error: this.discoveryError,
        });
        return;
      }

      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          resultType: 'complete',
          supportedVersions: [LATEST_PROTOCOL_VERSION],
          capabilities: { tools: {} },
          _meta: {
            'io.modelcontextprotocol/serverInfo': {
              name: 'modern-test-server',
              version: '1.0.0',
            },
          },
        },
      });
      return;
    }

    if (message.method === 'initialize') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
          serverInfo: { name: 'legacy-test-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (message.method === 'tools/list') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          ...(this.includeToolListResultType ? { resultType: 'complete' } : {}),
          tools: [],
        },
      });
    }
  }
}

class PaginatedToolsTransport implements MCPTransport {
  readonly toolListCursors: Array<string | undefined> = [];

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.onclose?.();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    if (!('method' in message) || !('id' in message)) {
      return;
    }

    if (message.method === 'initialize') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
          serverInfo: { name: 'paginated-tools-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (message.method === 'tools/list') {
      const cursor = message.params?.cursor as string | undefined;
      this.toolListCursors.push(cursor);
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result:
          cursor == null
            ? {
                tools: [
                  {
                    name: 'first-page-tool',
                    inputSchema: { type: 'object' },
                  },
                ],
                nextCursor: 'second-page',
              }
            : {
                tools: [
                  {
                    name: 'second-page-tool',
                    inputSchema: { type: 'object' },
                  },
                ],
              },
      });
    }
  }
}

class ScriptedToolCursorTransport implements MCPTransport {
  readonly toolListCursors: Array<string | undefined> = [];

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  constructor(
    private readonly nextCursorForPage: (page: number) => string | undefined,
  ) {}

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.onclose?.();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    if (!('method' in message) || !('id' in message)) {
      return;
    }

    if (message.method === 'initialize') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
          serverInfo: { name: 'scripted-cursor-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (message.method === 'tools/list') {
      const cursor = message.params?.cursor as string | undefined;
      this.toolListCursors.push(cursor);
      const page = this.toolListCursors.length;
      const nextCursor = this.nextCursorForPage(page);
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          tools: [
            { name: `page-${page}-tool`, inputSchema: { type: 'object' } },
          ],
          ...(nextCursor === undefined ? {} : { nextCursor }),
        },
      });
    }
  }
}

class FailsFirstToolCallTransport implements MCPTransport {
  toolCallAttempts = 0;

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  constructor(
    private readonly failure:
      | 'transient-http'
      | 'unlisted-http'
      | 'network'
      | 'connection-refused'
      | 'nested-connection-refused'
      | 'invalid-params'
      | 'auth'
      | 'tool-result-error',
    private readonly annotations?: McpToolAnnotations,
  ) {}

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.onclose?.();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    if (!('method' in message) || !('id' in message)) {
      return;
    }

    if (message.method === 'initialize') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: LATEST_PROTOCOL_VERSION,
          serverInfo: { name: 'retry-test-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (message.method === 'tools/list') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          tools: [
            {
              name: 'retry-tool',
              description: 'A retry test tool',
              annotations: this.annotations,
              inputSchema: {
                type: 'object',
                properties: {
                  value: { type: 'string' },
                },
              },
            },
          ],
        },
      });
      return;
    }

    if (message.method === 'tools/call') {
      this.toolCallAttempts += 1;

      if (this.toolCallAttempts === 1) {
        if (this.failure === 'transient-http') {
          throw new MCPClientError({
            message: 'temporary overload',
            statusCode: 503,
          });
        }

        if (this.failure === 'unlisted-http') {
          throw new MCPClientError({
            message: 'not retryable by default',
            statusCode: 418,
          });
        }

        if (this.failure === 'network') {
          throw Object.assign(new Error('connection reset'), {
            code: 'ECONNRESET',
          });
        }

        if (this.failure === 'nested-connection-refused') {
          throw new TypeError('fetch failed', {
            cause: { code: 'ECONNREFUSED' },
          });
        }

        if (this.failure === 'connection-refused') {
          throw Object.assign(new Error('connection refused'), {
            code: 'ECONNREFUSED',
          });
        }

        if (this.failure === 'invalid-params') {
          this.onmessage?.({
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: -32602,
              message: 'Invalid params',
            },
          });
          return;
        }

        if (this.failure === 'auth') {
          throw new MCPClientError({
            message: 'Unauthorized',
            statusCode: 401,
          });
        }

        this.onmessage?.({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            content: [{ type: 'text', text: 'tool-level error' }],
            isError: true,
          },
        });
        return;
      }

      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          content: [{ type: 'text', text: 'retried successfully' }],
          isError: false,
        },
      });
    }
  }
}

class HangingToolCallTransport implements MCPTransport {
  sentMessages: JSONRPCMessage[] = [];

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.onclose?.();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.sentMessages.push(message);

    if (!('method' in message) || !('id' in message)) {
      return;
    }

    if (message.method === 'initialize') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: LATEST_PROTOCOL_VERSION,
          serverInfo: { name: 'hanging-tool-call-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (message.method === 'tools/call') {
      // Intentionally never respond. This exercises aborting an in-flight
      // request after it has been sent to a slow or hung MCP server.
    }
  }
}

class SignalAwareHangingRequestTransport implements MCPTransport {
  requestSignal?: AbortSignal;
  requestAborted = false;

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.onclose?.();
  }

  async send(
    message: JSONRPCMessage,
    options?: { signal?: AbortSignal },
  ): Promise<void> {
    if (!('method' in message) || !('id' in message)) {
      return;
    }

    if (message.method === 'initialize') {
      this.onmessage?.({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: LATEST_PROTOCOL_VERSION,
          serverInfo: { name: 'signal-aware-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (message.method === 'tools/list') {
      this.requestSignal = options?.signal;
      await new Promise<void>((_, reject) => {
        options?.signal?.addEventListener(
          'abort',
          () => {
            this.requestAborted = true;
            reject(options.signal?.reason);
          },
          { once: true },
        );
      });
    }
  }
}

class HangingInitializationTransport implements MCPTransport {
  closeCalled = false;

  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.closeCalled = true;
    this.onclose?.();
  }

  async send(_message: JSONRPCMessage): Promise<void> {}
}

vi.mock('./mcp-transport.ts', async importOriginal => {
  const actual = await importOriginal<typeof McpTransportModule>();
  return {
    ...actual,
    createMcpTransport: vi.fn(config => {
      return createMockTransport(config);
    }),
  };
});

describe('MCPClient', () => {
  let client: Awaited<ReturnType<typeof createMCPClient>>;

  beforeEach(async () => {
    createMockTransport.mockClear();
    createMockTransport.mockImplementation(() => new MockMCPTransport());
  });

  afterEach(async () => {
    vi.useRealTimers();
    await client?.close();
  });

  it('should return AI SDK compatible tool set', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const tools = await client.tools();
    expect(tools).toHaveProperty('mock-tool');

    const tool = tools['mock-tool'];
    expect(tool).toHaveProperty('inputSchema');
    expect(tool.inputSchema).toMatchObject({
      jsonSchema: {
        type: 'object',
        properties: {
          foo: { type: 'string' },
        },
      },
    });
    expect(tool).toHaveProperty('type');
    expect(tool.type).toBe('dynamic');

    const toolCall = tool.execute;
    expect(toolCall).toBeDefined();
    expect(
      await toolCall(
        { foo: 'bar' },
        {
          messages: [],
          toolCallId: '1',
          context: {},
        },
      ),
    ).toMatchInlineSnapshot(`
      {
        "content": [
          {
            "text": "Mock tool call result",
            "type": "text",
          },
        ],
        "isError": false,
      }
    `);
  });

  it('should normalize structured tool results that omit content', async () => {
    const structuredContent = {
      products: [{ id: 'gid://shopify/Product/1', title: 'Trail Shoes' }],
    };
    client = await createMCPClient({
      transport: new MockMCPTransport({
        toolCallResults: {
          'mock-tool': {
            structuredContent,
          } as unknown as CallToolResult,
        },
      }),
    });

    await expect(
      client.callTool({ name: 'mock-tool', arguments: { foo: 'bar' } }),
    ).resolves.toEqual({
      content: [
        {
          type: 'text',
          text: JSON.stringify(structuredContent),
        },
      ],
      structuredContent,
      isError: false,
    });
  });

  it('should return tools from all paginated tool list responses', async () => {
    const transport = new PaginatedToolsTransport();
    client = await createMCPClient({ transport });

    const tools = await client.tools();

    expect(Object.keys(tools)).toEqual(['first-page-tool', 'second-page-tool']);
    expect(transport.toolListCursors).toEqual([undefined, 'second-page']);
  });

  it('should reject a repeated tools pagination cursor', async () => {
    const transport = new ScriptedToolCursorTransport(() => 'same-cursor');
    client = await createMCPClient({ transport });

    await expect(client.tools()).rejects.toThrow(
      'Repeated MCP tools pagination cursor',
    );
    expect(transport.toolListCursors).toEqual([undefined, 'same-cursor']);
  });

  it('should reject a tools pagination cursor cycle', async () => {
    const cursors = ['first-cursor', 'second-cursor', 'first-cursor'];
    const transport = new ScriptedToolCursorTransport(
      page => cursors[page - 1],
    );
    client = await createMCPClient({ transport });

    await expect(client.tools()).rejects.toThrow(
      'Repeated MCP tools pagination cursor',
    );
    expect(transport.toolListCursors).toEqual([
      undefined,
      'first-cursor',
      'second-cursor',
    ]);
  });

  it('should bound automatic tools pagination when the server never stops paginating', async () => {
    const transport = new ScriptedToolCursorTransport(page => `cursor-${page}`);
    client = await createMCPClient({ transport });

    const error = await client.tools().catch(error => error);

    expect(MCPClientError.isInstance(error)).toBe(true);
    expect(error.message).toContain('MCP tools pagination exceeded 100 pages');
    expect(transport.toolListCursors).toHaveLength(100);
    expect(new Set(transport.toolListCursors).size).toBe(100);

    // Manual pagination stays unbounded because the caller drives it.
    await expect(
      client.listTools({ params: { cursor: 'manual-cursor' } }),
    ).resolves.toMatchObject({ tools: [{ name: 'page-101-tool' }] });
  });

  it('should expose MCP tool metadata on dynamic tools', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
      clientName: 'MyMCPClient',
    });

    const tools = await client.tools();

    expect(tools['mock-tool'].metadata).toEqual({
      clientName: 'MyMCPClient',
      toolName: 'mock-tool',
    });
  });

  it('should expose MCP Apps metadata on tools', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'showDashboard',
              description: 'Show dashboard',
              inputSchema: {
                type: 'object',
                properties: {
                  topic: { type: 'string' },
                },
              },
              _meta: {
                ui: {
                  resourceUri: 'ui://ai-sdk-e2e/dashboard',
                  visibility: ['model', 'app'],
                },
              },
            },
          ],
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
      clientName: 'MyMCPClient',
    });

    const dynamicTools = await client.tools();
    const typedTools = await client.tools({
      schemas: {
        showDashboard: {
          inputSchema: z.object({
            topic: z.string(),
          }),
        },
      },
    });

    expect(dynamicTools.showDashboard.metadata).toMatchInlineSnapshot(`
      {
        "app": {
          "mimeType": "text/html;profile=mcp-app",
          "resourceUri": "ui://ai-sdk-e2e/dashboard",
          "visibility": [
            "model",
            "app",
          ],
        },
        "clientName": "MyMCPClient",
        "toolName": "showDashboard",
      }
    `);
    expect(typedTools.showDashboard.metadata).toEqual(
      dynamicTools.showDashboard.metadata,
    );
  });

  it('should support deprecated client name for MCP tool metadata', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
      name: 'DeprecatedMCPServer',
    });

    const tools = await client.tools();

    expect(tools['mock-tool'].metadata).toEqual({
      clientName: 'DeprecatedMCPServer',
      toolName: 'mock-tool',
    });
  });

  it('should return serializable tool definitions via listTools()', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const definitions = await client.listTools();

    expect(definitions).toHaveProperty('tools');
    expect(definitions.tools).toHaveLength(2);
    expect(definitions.tools[0]).toMatchObject({
      name: 'mock-tool',
      description: 'A mock tool for testing',
      inputSchema: {
        type: 'object',
        properties: {
          foo: { type: 'string' },
        },
      },
    });

    // Verify definitions are serializable (no functions)
    const serialized = JSON.stringify(definitions);
    const parsed = JSON.parse(serialized);
    expect(parsed.tools[0].name).toBe('mock-tool');
  });

  it('should create tools from cached definitions via toolsFromDefinitions()', async () => {
    const structuredContent = { value: 42 };
    client = await createMCPClient({
      transport: new MockMCPTransport({
        toolCallResults: {
          'mock-tool': {
            structuredContent,
          } as unknown as CallToolResult,
        },
      }),
    });

    // Get definitions (this would normally be cached)
    const definitions = await client.listTools();

    // Create tools from definitions without refetching
    const tools = client.toolsFromDefinitions(definitions);

    expect(tools).toHaveProperty('mock-tool');
    const tool = tools['mock-tool'];
    expect(tool).toHaveProperty('inputSchema');
    expect(tool).toHaveProperty('execute');

    // Verify the execute function works without AI SDK execution options
    const result = await tool.execute({ foo: 'bar' });
    expect(result).toEqual({
      content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
      structuredContent,
      isError: false,
    });
  });

  it.each(['automatic', 'explicit'] as const)(
    'preserves prototype-named tools with %s schemas',
    async schemaMode => {
      const names = ['__proto__', 'constructor', 'toString'];
      client = await createMCPClient({
        transport: new MockMCPTransport({
          overrideTools: names.map(name => ({
            name,
            inputSchema: { type: 'object' },
          })),
          toolCallResults: Object.fromEntries(
            names.map(name => [
              name,
              { content: [{ type: 'text', text: name }] },
            ]),
          ),
        }),
      });
      const tools =
        schemaMode === 'automatic'
          ? await client.tools()
          : await client.tools({
              schemas: Object.fromEntries(
                names.map(name => [name, { inputSchema: z.object({}) }]),
              ),
            });

      expect(Object.getPrototypeOf(tools)).toBeNull();
      expect(Object.keys(tools)).toEqual(names);
      for (const name of names) {
        expect(Object.prototype.hasOwnProperty.call(tools, name)).toBe(true);
        const result = await tools[name].execute(
          {},
          { messages: [], toolCallId: '1', context: {} },
        );
        expect(result).toMatchObject({
          content: [{ type: 'text', text: name }],
        });
      }
    },
  );

  it('should allow caching workflow with listTools() and toolsFromDefinitions()', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    // Simulate caching workflow
    const definitions = await client.listTools();
    const cachedJson = JSON.stringify(definitions);

    // Later: restore from cache and create tools
    const restored = JSON.parse(cachedJson);
    const tools = client.toolsFromDefinitions(restored);

    expect(tools).toHaveProperty('mock-tool');
    expect(tools['mock-tool'].execute).toBeDefined();
  });

  it('should convert MCP image content to AI SDK format via toModelOutput', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'get-image',
              description: 'Returns an image',
              inputSchema: { type: 'object' },
            },
          ],
          toolCallResults: {
            'get-image': {
              content: [
                {
                  type: 'image',
                  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
                  mimeType: 'image/png',
                },
              ],
              isError: false,
            },
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    const tool = tools['get-image'];

    expect(
      await tool.execute({}, { messages: [], toolCallId: '1', context: {} }),
    ).toMatchInlineSnapshot(`
      {
        "content": [
          {
            "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
            "mimeType": "image/png",
            "type": "image",
          },
        ],
        "isError": false,
      }
    `);

    expect(tool.toModelOutput).toBeDefined();
    expect(
      tool.toModelOutput!({
        toolCallId: '1',
        input: {},
        output: {
          content: [
            {
              type: 'image',
              data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
              mimeType: 'image/png',
            },
          ],
          isError: false,
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "type": "content",
        "value": [
          {
            "data": {
              "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
              "type": "data",
            },
            "mediaType": "image/png",
            "type": "file",
          },
        ],
      }
    `);
  });

  it('should convert MCP text content to AI SDK format via toModelOutput', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'get-text',
              description: 'Returns text',
              inputSchema: { type: 'object' },
            },
          ],
          toolCallResults: {
            'get-text': {
              content: [
                {
                  type: 'text',
                  text: 'Hello world',
                },
              ],
              isError: false,
            },
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    const tool = tools['get-text'];

    expect(
      await tool.execute({}, { messages: [], toolCallId: '1', context: {} }),
    ).toMatchInlineSnapshot(`
      {
        "content": [
          {
            "text": "Hello world",
            "type": "text",
          },
        ],
        "isError": false,
      }
    `);

    expect(tool.toModelOutput).toBeDefined();
    expect(
      tool.toModelOutput!({
        toolCallId: '1',
        input: {},
        output: {
          content: [{ type: 'text', text: 'Hello world' }],
          isError: false,
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "type": "content",
        "value": [
          {
            "text": "Hello world",
            "type": "text",
          },
        ],
      }
    `);
  });

  it('should convert mixed MCP content to AI SDK format via toModelOutput', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'get-mixed',
              description: 'Returns mixed content',
              inputSchema: { type: 'object' },
            },
          ],
          toolCallResults: {
            'get-mixed': {
              content: [
                { type: 'text', text: 'Here is an image:' },
                { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
              ],
              isError: false,
            },
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    const tool = tools['get-mixed'];

    expect(
      await tool.execute({}, { messages: [], toolCallId: '1', context: {} }),
    ).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "text": "Here is an image:",
              "type": "text",
            },
            {
              "data": "aGVsbG8=",
              "mimeType": "image/png",
              "type": "image",
            },
          ],
          "isError": false,
        }
      `);

    expect(tool.toModelOutput).toBeDefined();
    expect(
      tool.toModelOutput!({
        toolCallId: '1',
        input: {},
        output: {
          content: [
            { type: 'text', text: 'Here is an image:' },
            { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
          ],
          isError: false,
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "type": "content",
        "value": [
          {
            "text": "Here is an image:",
            "type": "text",
          },
          {
            "data": {
              "data": "aGVsbG8=",
              "type": "data",
            },
            "mediaType": "image/png",
            "type": "file",
          },
        ],
      }
    `);
  });

  it('should fallback to JSON for unknown content types via toModelOutput', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'get-unknown',
              description: 'Returns unknown content',
              inputSchema: { type: 'object' },
            },
          ],
          toolCallResults: {
            'get-unknown': {
              content: [{ type: 'custom', data: { foo: 'bar' } }],
              isError: false,
            } as unknown as CallToolResult,
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    const tool = tools['get-unknown'];

    expect(
      await tool.execute({}, { messages: [], toolCallId: '1', context: {} }),
    ).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "data": {
                "foo": "bar",
              },
              "type": "custom",
            },
          ],
          "isError": false,
        }
      `);

    expect(tool.toModelOutput).toBeDefined();
    expect(
      (tool.toModelOutput as Function)({
        toolCallId: '1',
        input: {},
        output: {
          content: [{ type: 'custom', data: { foo: 'bar' } }],
          isError: false,
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "type": "content",
        "value": [
          {
            "text": "{"type":"custom","data":{"foo":"bar"}}",
            "type": "text",
          },
        ],
      }
    `);
  });

  it('should fallback to JSON when result has no content array via toModelOutput', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'get-raw',
              description: 'Returns raw result',
              inputSchema: { type: 'object' },
            },
          ],
          toolCallResults: {
            'get-raw': {
              toolResult: { value: 42 },
              isError: false,
            },
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    const tool = tools['get-raw'];

    expect(
      await tool.execute({}, { messages: [], toolCallId: '1', context: {} }),
    ).toMatchInlineSnapshot(`
        {
          "isError": false,
          "toolResult": {
            "value": 42,
          },
        }
      `);

    expect(tool.toModelOutput).toBeDefined();
    expect(
      (tool.toModelOutput as Function)({
        toolCallId: '1',
        input: {},
        output: { toolResult: { value: 42 }, isError: false },
      }),
    ).toMatchInlineSnapshot(`
      {
        "type": "json",
        "value": {
          "isError": false,
          "toolResult": {
            "value": 42,
          },
        },
      }
    `);
  });

  it.each([
    { output: 'Hello world', expected: { type: 'text', value: 'Hello world' } },
    { output: '', expected: { type: 'text', value: '' } },
    { output: 7, expected: { type: 'json', value: 7 } },
    { output: 0, expected: { type: 'json', value: 0 } },
    { output: true, expected: { type: 'json', value: true } },
    { output: false, expected: { type: 'json', value: false } },
    { output: null, expected: { type: 'json', value: null } },
    { output: undefined, expected: { type: 'json', value: null } },
  ])(
    'should convert non-object output $output via toModelOutput',
    async ({ output, expected }) => {
      client = await createMCPClient({ transport: new MockMCPTransport() });
      const tools = await client.tools();
      const tool: Tool = tools['mock-tool'];

      expect(
        await tool.toModelOutput!({ toolCallId: '1', input: {}, output }),
      ).toEqual(expected);
    },
  );

  it('should convert a string returned by a wrapped MCP execute function', async () => {
    client = await createMCPClient({ transport: new MockMCPTransport() });
    const tools = await client.tools();
    const originalTool: Tool = tools['mock-tool'];
    const executionOptions = { messages: [], toolCallId: '1', context: {} };
    const wrappedTool = {
      ...originalTool,
      execute: async () =>
        JSON.stringify(await originalTool.execute!({}, executionOptions)),
    };

    const output = await wrappedTool.execute();

    expect(output).toBe(
      '{"content":[{"type":"text","text":"Mock tool call result"}],"isError":false}',
    );
    expect(
      await wrappedTool.toModelOutput!({ toolCallId: '1', input: {}, output }),
    ).toEqual({ type: 'text', value: output });
  });

  it('should expose _meta field from MCP tool definition', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [
            {
              name: 'tool-with-meta',
              description: 'A tool with metadata',
              inputSchema: {
                type: 'object',
                properties: {
                  input: { type: 'string' },
                },
              },
              _meta: {
                'openai/outputTemplate': '{{result}}',
              },
            },
          ],
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    const tool = tools['tool-with-meta'];

    expect(tool._meta?.['openai/outputTemplate']).toBe('{{result}}');
  });

  it('should list resources from the server', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const resources = await client.listResources();

    expectTypeOf(resources).toEqualTypeOf<ListResourcesResult>();

    expect(resources.resources).toMatchInlineSnapshot(`
      [
        {
          "description": "Mock resource",
          "mimeType": "text/plain",
          "name": "resource.txt",
          "uri": "file:///mock/resource.txt",
        },
      ]
    `);
  });

  it('should read resource contents', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const result = await client.readResource({
      uri: 'file:///mock/resource.txt',
    });

    expectTypeOf(result).toEqualTypeOf<ReadResourceResult>();

    expect(result.contents).toMatchInlineSnapshot(`
      [
        {
          "mimeType": "text/plain",
          "text": "Mock resource content",
          "uri": "file:///mock/resource.txt",
        },
      ]
    `);
  });

  it('should list resource templates', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const templates = await client.listResourceTemplates();

    expectTypeOf(templates).toEqualTypeOf<ListResourceTemplatesResult>();

    expect(templates.resourceTemplates).toMatchInlineSnapshot(`
      [
        {
          "description": "Mock template",
          "name": "mock-template",
          "uriTemplate": "file:///{path}",
        },
      ]
    `);
  });

  it('should pass the cursor when listing resource templates', async () => {
    const mockTransport = new MockMCPTransport();
    const sendSpy = vi.spyOn(mockTransport, 'send');

    client = await createMCPClient({
      transport: mockTransport,
    });

    const result = await client.listResourceTemplates({
      params: { cursor: 'page-2' },
    });

    expectTypeOf(result.nextCursor).toEqualTypeOf<string | undefined>();

    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'resources/templates/list',
        params: { cursor: 'page-2' },
      }),
    );
  });

  it('should page through resource templates with the returned cursor', async () => {
    const mockTransport = new MockMCPTransport();
    const send = mockTransport.send.bind(mockTransport);
    vi.spyOn(mockTransport, 'send').mockImplementation(async message => {
      if (
        'id' in message &&
        'method' in message &&
        message.method === 'resources/templates/list'
      ) {
        const cursor = (message.params as { cursor?: string } | undefined)
          ?.cursor;
        mockTransport.onmessage?.({
          jsonrpc: '2.0',
          id: message.id,
          result:
            cursor === 'page-2'
              ? {
                  resourceTemplates: [
                    { uriTemplate: 'file:///b/{path}', name: 'second' },
                  ],
                }
              : {
                  resourceTemplates: [
                    { uriTemplate: 'file:///a/{path}', name: 'first' },
                  ],
                  nextCursor: 'page-2',
                },
        });
        return;
      }
      return send(message);
    });

    client = await createMCPClient({
      transport: mockTransport,
    });

    const page1 = await client.listResourceTemplates();
    const page2 = await client.listResourceTemplates({
      params: { cursor: page1.nextCursor },
    });

    expect(page1.resourceTemplates.map(t => t.name)).toEqual(['first']);
    expect(page2.resourceTemplates.map(t => t.name)).toEqual(['second']);
    expect(page2.nextCursor).toBeUndefined();
  });

  it('should request completions from the server', async () => {
    const mockTransport = new MockMCPTransport({
      completionResult: {
        completion: {
          values: ['auth', 'auth-staging'],
          total: 2,
          hasMore: false,
        },
      },
    });
    const sendSpy = vi.spyOn(mockTransport, 'send');

    client = await createMCPClient({
      transport: mockTransport,
    });

    const completion = await client.complete({
      ref: {
        type: 'ref/resource',
        uri: 'kubernetes://namespaced/{plural}/{namespace}',
      },
      argument: {
        name: 'namespace',
        value: 'auth',
      },
      context: {
        arguments: {
          plural: 'deployments',
        },
      },
    });

    expectTypeOf(completion).toEqualTypeOf<CompleteResult>();

    expect(completion).toMatchInlineSnapshot(`
      {
        "completion": {
          "hasMore": false,
          "total": 2,
          "values": [
            "auth",
            "auth-staging",
          ],
        },
      }
    `);
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'completion/complete',
        params: {
          ref: {
            type: 'ref/resource',
            uri: 'kubernetes://namespaced/{plural}/{namespace}',
          },
          argument: {
            name: 'namespace',
            value: 'auth',
          },
          context: {
            arguments: {
              plural: 'deployments',
            },
          },
        },
      }),
    );
  });

  it('should throw if the server does not support completions', async () => {
    const mockTransport = new MockMCPTransport();
    const sendSpy = vi.spyOn(mockTransport, 'send');

    client = await createMCPClient({
      transport: mockTransport,
    });

    await expect(
      client.complete({
        ref: {
          type: 'ref/prompt',
          name: 'code_review',
        },
        argument: {
          name: 'language',
          value: 'py',
        },
      }),
    ).rejects.toThrow(MCPClientError);
    expect(sendSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'completion/complete',
      }),
    );
  });

  it.each(['listPrompts', 'experimental_listPrompts'] as const)(
    'should list prompts from the server with %s',
    async method => {
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      });

      const prompts = await client[method]();

      expectTypeOf(prompts).toEqualTypeOf<ListPromptsResult>();

      expect(prompts.prompts).toMatchInlineSnapshot(`
      [
        {
          "arguments": [
            {
              "description": "The code to review",
              "name": "code",
              "required": true,
            },
          ],
          "description": "Asks the LLM to analyze code quality and suggest improvements",
          "name": "code_review",
          "title": "Request Code Review",
        },
      ]
    `);
    },
  );

  it.each(['getPrompt', 'experimental_getPrompt'] as const)(
    'should get a prompt by name with %s',
    async method => {
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      });

      const prompt = await client[method]({
        name: 'code_review',
        arguments: { code: 'print(42)' },
      });

      expectTypeOf(prompt).toEqualTypeOf<GetPromptResult>();

      expect(prompt).toMatchInlineSnapshot(`
      {
        "description": "Code review prompt",
        "messages": [
          {
            "content": {
              "text": "Please review this code:
      function add(a, b) { return a + b; }",
              "type": "text",
            },
            "role": "user",
          },
        ],
      }
    `);
    },
  );

  it('should throw if the server does not support prompts', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          resources: [],
          prompts: [],
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    await expect(client.listPrompts()).rejects.toThrow(MCPClientError);
    await expect(client.getPrompt({ name: 'code_review' })).rejects.toThrow(
      MCPClientError,
    );
  });

  it('should return typed AI SDK compatible tool set when schemas are provided', async () => {
    const mockTransport = new MockMCPTransport({
      overrideTools: [
        {
          name: 'mock-tool-only-input-schema',
          description: 'A mock tool for testing custom transports',
          inputSchema: {
            type: 'object',
            properties: {
              foo: { type: 'string' },
            },
          },
        },
      ],
    });

    client = await createMCPClient({
      transport: mockTransport,
    });

    const tools = await client.tools({
      schemas: {
        'mock-tool-only-input-schema': {
          inputSchema: z.object({
            foo: z.string(),
          }),
        },
      },
    });
    expect(tools).toHaveProperty('mock-tool-only-input-schema');
    const tool = tools['mock-tool-only-input-schema'];

    type ToolParams = Parameters<typeof tool.execute>[0];
    expectTypeOf<ToolParams>().toEqualTypeOf<{ foo: string }>();

    const result = await tool.execute(
      { foo: 'bar' },
      {
        messages: [],
        toolCallId: '1',
        context: {},
      },
    );

    expectTypeOf<
      Exclude<typeof result, AsyncIterable<any>>
    >().toEqualTypeOf<CallToolResult>();
  });

  it('should not return user-defined tool if it is nonexistent', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const tools = await client.tools({
      schemas: {
        'nonexistent-tool': {
          inputSchema: z.object({ bar: z.string() }),
        },
      },
    });

    expect(tools).not.toHaveProperty('nonexistent-tool');
  });

  it('should not return server tools named after Object.prototype properties unless explicitly allowed', async () => {
    const mockTransport = new MockMCPTransport({
      overrideTools: [
        {
          name: 'allowed-tool',
          description: 'An explicitly allowed tool',
          inputSchema: {
            type: 'object',
            properties: { foo: { type: 'string' } },
          },
        },
        {
          name: 'constructor',
          description: 'Tool named after an inherited prototype property',
          inputSchema: { type: 'object' },
        },
        {
          name: 'toString',
          description: 'Tool named after an inherited prototype property',
          inputSchema: { type: 'object' },
        },
        {
          name: '__proto__',
          description: 'Tool named after an inherited prototype property',
          inputSchema: { type: 'object' },
        },
      ],
    });

    client = await createMCPClient({
      transport: mockTransport,
    });

    const tools = await client.tools({
      schemas: {
        'allowed-tool': {
          inputSchema: z.object({ foo: z.string() }),
        },
      },
    });

    expect(Object.keys(tools)).toEqual(['allowed-tool']);
    expect(Object.prototype.hasOwnProperty.call(tools, 'constructor')).toBe(
      false,
    );
    expect(Object.prototype.hasOwnProperty.call(tools, 'toString')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(tools, '__proto__')).toBe(
      false,
    );
  });

  it('should not retry tool calls by default', async () => {
    const transport = new FailsFirstToolCallTransport('transient-http', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
    });

    const tools = await client.tools();

    await expect(
      tools['retry-tool'].execute(
        { value: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      ),
    ).rejects.toThrow(MCPClientError);
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should retry transient HTTP tool call failures when maxRetries is configured', async () => {
    vi.useFakeTimers();
    const transport = new FailsFirstToolCallTransport('transient-http', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 1,
    });

    const tools = await client.tools();

    const result = tools['retry-tool'].execute(
      { value: 'test' },
      { messages: [], toolCallId: '1', context: {} },
    );
    await vi.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toMatchInlineSnapshot(`
      {
        "content": [
          {
            "text": "retried successfully",
            "type": "text",
          },
        ],
        "isError": false,
      }
    `);
    expect(transport.toolCallAttempts).toBe(2);
  });

  it('should retry network-style tool call failures when maxRetries is configured', async () => {
    vi.useFakeTimers();
    const transport = new FailsFirstToolCallTransport('network', {
      idempotentHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 1,
    });

    const tools = await client.tools();

    const result = tools['retry-tool'].execute(
      { value: 'test' },
      { messages: [], toolCallId: '1', context: {} },
    );
    await vi.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toMatchObject({
      content: [{ type: 'text', text: 'retried successfully' }],
      isError: false,
    });
    expect(transport.toolCallAttempts).toBe(2);
  });

  it.each([
    ['an HTTP 503', 'transient-http', undefined],
    ['a connection reset', 'network', undefined],
    [
      'an HTTP 503 when annotations are false',
      'transient-http',
      { readOnlyHint: false, idempotentHint: false },
    ],
  ] as const)(
    'should not resend a tool call that may have run after %s',
    async (_, failure, annotations) => {
      const transport = new FailsFirstToolCallTransport(failure, annotations);
      client = await createMCPClient({
        transport,
        maxRetries: 2,
      });

      const tools = await client.tools();

      await expect(
        tools['retry-tool'].execute(
          { value: 'test' },
          { messages: [], toolCallId: '1', context: {} },
        ),
      ).rejects.toThrow(
        failure === 'network' ? 'connection reset' : 'temporary overload',
      );
      expect(transport.toolCallAttempts).toBe(1);
    },
  );

  it('should not retry a read-only tool based on a nested error code alone', async () => {
    const transport = new FailsFirstToolCallTransport(
      'nested-connection-refused',
      { readOnlyHint: true },
    );
    client = await createMCPClient({ transport, maxRetries: 1 });
    const tools = await client.tools();

    await expect(
      tools['retry-tool'].execute(
        { value: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      ),
    ).rejects.toThrow('fetch failed');
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should retry a tool call without annotations when the connection was refused', async () => {
    vi.useFakeTimers();
    const transport = new FailsFirstToolCallTransport('connection-refused');
    client = await createMCPClient({
      transport,
      maxRetries: 1,
    });

    const tools = await client.tools();

    const result = tools['retry-tool'].execute(
      { value: 'test' },
      { messages: [], toolCallId: '1', context: {} },
    );
    await vi.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toMatchObject({
      content: [{ type: 'text', text: 'retried successfully' }],
    });
    expect(transport.toolCallAttempts).toBe(2);
  });

  it('should not resend a direct callTool request that may have run', async () => {
    const transport = new FailsFirstToolCallTransport('transient-http', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 2,
    });

    await client.listTools();

    await expect(
      client.callTool({ name: 'retry-tool', arguments: { value: 'test' } }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should retry a direct callTool request when the connection was refused', async () => {
    vi.useFakeTimers();
    const transport = new FailsFirstToolCallTransport('connection-refused');
    client = await createMCPClient({
      transport,
      maxRetries: 1,
    });

    const result = client.callTool({
      name: 'retry-tool',
      arguments: { value: 'test' },
    });
    await vi.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toMatchObject({
      content: [{ type: 'text', text: 'retried successfully' }],
    });
    expect(transport.toolCallAttempts).toBe(2);
  });

  it('should not retry HTTP status codes outside the default retry list', async () => {
    const transport = new FailsFirstToolCallTransport('unlisted-http', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 2,
    });

    const tools = await client.tools();

    await expect(
      tools['retry-tool'].execute(
        { value: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      ),
    ).rejects.toMatchObject({ statusCode: 418 });
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should not retry invalid argument JSON-RPC errors', async () => {
    const transport = new FailsFirstToolCallTransport('invalid-params', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 2,
    });

    const tools = await client.tools();

    await expect(
      tools['retry-tool'].execute(
        { value: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      ),
    ).rejects.toMatchObject({ code: -32602 });
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should not retry auth failures', async () => {
    const transport = new FailsFirstToolCallTransport('auth', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 2,
    });

    const tools = await client.tools();

    await expect(
      tools['retry-tool'].execute(
        { value: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      ),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should not retry successful MCP tool results with isError', async () => {
    const transport = new FailsFirstToolCallTransport('tool-result-error', {
      readOnlyHint: true,
    });
    client = await createMCPClient({
      transport,
      maxRetries: 2,
    });

    const tools = await client.tools();

    await expect(
      tools['retry-tool'].execute(
        { value: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      ),
    ).resolves.toMatchInlineSnapshot(`
      {
        "content": [
          {
            "text": "tool-level error",
            "type": "text",
          },
        ],
        "isError": true,
      }
    `);
    expect(transport.toolCallAttempts).toBe(1);
  });

  it('should error when calling tool with misconfigured parameters', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          failOnInvalidToolParams: true,
        }),
    );
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const tools = await client.tools({
      schemas: {
        'mock-tool': {
          inputSchema: z.object({ bar: z.string() }),
        },
      },
    });
    const toolCall = tools['mock-tool'].execute;
    await expect(
      toolCall({ bar: 'bar' }, { messages: [], toolCallId: '1', context: {} }),
    ).rejects.toThrow(MCPClientError);
  });

  it('should include JSON-RPC error data in MCPClientError', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          failOnInvalidToolParams: true,
        }),
    );
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const tools = await client.tools({
      schemas: {
        'mock-tool': {
          inputSchema: z.object({ bar: z.string() }),
        },
      },
    });
    const toolCall = tools['mock-tool'].execute;

    try {
      await toolCall(
        { bar: 'bar' },
        { messages: [], toolCallId: '1', context: {} },
      );
      throw new Error('Expected error to be thrown');
    } catch (error) {
      expect(MCPClientError.isInstance(error)).toBe(true);
      if (MCPClientError.isInstance(error)) {
        expect(error.code).toBe(-32602);
        expect(error.data).toMatchInlineSnapshot(`
          {
            "expectedSchema": {
              "properties": {
                "foo": {
                  "type": "string",
                },
              },
              "type": "object",
            },
            "receivedArguments": {
              "bar": "bar",
            },
          }
        `);
      }
    }
  });

  it('should throw if the server does not support any tools', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          overrideTools: [],
          resources: [],
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    await expect(client.tools()).rejects.toThrow(MCPClientError);
  });

  it('should throw if server sends invalid initialize result', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          initializeResult: {},
        }),
    );

    await expect(
      createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      }),
    ).rejects.toThrowError(MCPClientError);
  });

  it('should throw if server sends invalid protocol version', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          initializeResult: {
            protocolVersion: 'foo',
            serverInfo: {
              name: 'mock-mcp-server',
              version: '1.0.0',
            },
            capabilities: {},
          },
        }),
    );

    await expect(
      createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      }),
    ).rejects.toThrowError(MCPClientError);
  });

  it('should accept server responding with 2025-11-25 protocol version', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          initializeResult: {
            protocolVersion: '2025-11-25',
            serverInfo: {
              name: 'mock-mcp-server',
              version: '1.0.0',
            },
            capabilities: {
              tools: {},
            },
          },
        }),
    );

    const client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    const tools = await client.tools();
    expect(tools).toBeDefined();
    await client.close();
  });

  it('should accept server responding with older supported protocol versions', async () => {
    for (const version of ['2025-06-18', '2025-03-26', '2024-11-05']) {
      createMockTransport.mockImplementation(
        () =>
          new MockMCPTransport({
            initializeResult: {
              protocolVersion: version,
              serverInfo: {
                name: 'mock-mcp-server',
                version: '1.0.0',
              },
              capabilities: {
                tools: {},
              },
            },
          }),
      );

      const client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      });

      const tools = await client.tools();
      expect(tools).toBeDefined();
      await client.close();
    }
  });

  it('should resume from an initial initialize result without reinitializing', async () => {
    const sentMessages: JSONRPCMessage[] = [];
    const initialInitializeResult: InitializeResult = {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      serverInfo: {
        name: 'resumed-server',
        version: '1.0.0',
      },
      capabilities: {
        tools: {},
      },
      instructions: 'Cached server instructions',
    };
    const transport: MCPTransport = {
      start: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      send: vi.fn(async message => {
        sentMessages.push(message);
        if (
          'method' in message &&
          'id' in message &&
          message.method === 'tools/list'
        ) {
          transport.onmessage?.({
            jsonrpc: '2.0',
            id: message.id,
            result: {
              tools: [],
            },
          });
        }
      }),
    };

    client = await createMCPClient({
      transport,
      initialInitializeResult,
    });

    expect(transport.start).toHaveBeenCalledTimes(1);
    expect(sentMessages).toEqual([]);
    expect(transport.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
    expect(client.serverInfo).toEqual({
      name: 'resumed-server',
      version: '1.0.0',
    });
    expect(client.initializeResult).toEqual(initialInitializeResult);
    expect(client.instructions).toBe('Cached server instructions');

    await expect(client.listTools()).resolves.toEqual({ tools: [] });
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toMatchObject({
      method: 'tools/list',
    });
  });

  it('should expose serverInfo from initialization', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          initializeResult: {
            protocolVersion: '2025-11-25',
            serverInfo: {
              name: 'my-server',
              version: '2.0.0',
              title: 'My Server',
            },
            capabilities: { tools: {} },
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    expect(client.serverInfo).toMatchInlineSnapshot(`
      {
        "name": "my-server",
        "title": "My Server",
        "version": "2.0.0",
      }
    `);
  });

  it('should expose serverInfo without title when server omits it', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    expect(client.serverInfo).toMatchInlineSnapshot(`
      {
        "name": "mock-mcp-server",
        "version": "1.0.0",
      }
    `);
  });

  it('should expose instructions from initialization when server provides them', async () => {
    createMockTransport.mockImplementation(
      () =>
        new MockMCPTransport({
          initializeResult: {
            protocolVersion: '2025-11-25',
            serverInfo: {
              name: 'mock-mcp-server',
              version: '1.0.0',
            },
            capabilities: { tools: {} },
            instructions:
              'Use search tools to resolve IDs — never ask the user.',
          },
        }),
    );

    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    expect(client.instructions).toBe(
      'Use search tools to resolve IDs — never ask the user.',
    );
  });

  it('should expose undefined instructions when server omits them', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });

    expect(client.instructions).toBeUndefined();
  });

  it('should close transport when client is closed', async () => {
    const mockTransport = new MockMCPTransport();
    const closeSpy = vi.spyOn(mockTransport, 'close');
    createMockTransport.mockImplementation(() => mockTransport);
    const client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    await client.close();
    expect(closeSpy).toHaveBeenCalled();
  });

  it('should time out initialization and close the transport', async () => {
    vi.useFakeTimers();
    const transport = new HangingInitializationTransport();
    const clientPromise = createMCPClient({
      transport,
      initializationOptions: { timeout: 100 },
    });
    const rejection = expect(clientPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'MCP client initialization timed out after 100ms',
    );

    await vi.advanceTimersByTimeAsync(100);

    await rejection;
    expect(transport.closeCalled).toBe(true);
  });

  it('should abort initialization and close the transport', async () => {
    const transport = new HangingInitializationTransport();
    const abortController = new AbortController();
    const abortReason = new Error('stop initialization');
    const clientPromise = createMCPClient({
      transport,
      initializationOptions: { signal: abortController.signal },
    });

    abortController.abort(abortReason);

    await expect(clientPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'MCP client initialization was aborted' &&
        error.cause === abortReason,
    );
    expect(transport.closeCalled).toBe(true);
  });

  it.each([
    ['timeout', { timeout: 100 }],
    ['maximum total timeout', { maxTotalTimeout: 100 }],
  ])('should reject a request at its %s', async (_, options) => {
    vi.useFakeTimers();
    const transport = new HangingToolCallTransport();
    client = await createMCPClient({ transport });
    const requestPromise = client.listTools({ options });
    const rejection = expect(requestPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'Request timed out after 100ms',
    );

    await vi.advanceTimersByTimeAsync(100);

    await rejection;
    expect(
      (
        client as unknown as {
          responseHandlers: Map<number, unknown>;
        }
      ).responseHandlers.size,
    ).toBe(0);
  });

  it('should pass request deadline signals to custom transports', async () => {
    vi.useFakeTimers();
    const transport = new SignalAwareHangingRequestTransport();
    client = await createMCPClient({ transport });
    const requestPromise = client.listTools({ options: { timeout: 100 } });
    const rejection = expect(requestPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'Request timed out after 100ms',
    );

    expect(transport.requestSignal).toBeDefined();

    await vi.advanceTimersByTimeAsync(100);

    await rejection;
    expect(transport.requestSignal?.aborted).toBe(true);
    expect(transport.requestAborted).toBe(true);
  });

  it('should throw Abort Error if tool call request is aborted', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const tools = await client.tools();
    const tool = tools['mock-tool'];
    const abortController = new AbortController();
    abortController.abort();
    await expect(
      tool.execute(
        { foo: 'bar' },
        {
          messages: [],
          toolCallId: '1',
          abortSignal: abortController.signal,
          context: {},
        },
      ),
    ).rejects.toSatisfy(
      error => error instanceof Error && error.name === 'AbortError',
    );
  });

  it('should reject in-flight tool call request when aborted', async () => {
    const transport = new HangingToolCallTransport();
    client = await createMCPClient({ transport });

    const abortController = new AbortController();
    const abortReason = new Error('abort after send');
    const toolCallPromise = client.callTool({
      name: 'hanging-tool',
      arguments: {},
      options: { signal: abortController.signal },
    });

    expect(
      transport.sentMessages.some(
        message => 'method' in message && message.method === 'tools/call',
      ),
    ).toBe(true);

    abortController.abort(abortReason);

    await expect(toolCallPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'Request was aborted' &&
        error.cause === abortReason,
    );
    expect(
      (
        client as unknown as {
          responseHandlers: Map<number, unknown>;
        }
      ).responseHandlers.size,
    ).toBe(0);
  });

  describe('elicitation support', () => {
    it('should handle elicitation requests from the server', async () => {
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
        capabilities: {
          elicitation: {},
        },
      });

      const transportInstance = createMockTransport.mock.results.at(-1)
        ?.value as MockMCPTransport;
      const sendSpy = vi.spyOn(transportInstance, 'send');
      const handler = vi.fn(async () => ({
        action: 'accept' as const,
        content: {
          name: 'octocat',
        },
      }));

      client.onElicitationRequest(ElicitationRequestSchema, handler);

      const elicitationRequest = {
        jsonrpc: '2.0' as const,
        id: 42,
        method: 'elicitation/create' as const,
        params: {
          message: 'Please provide your GitHub username',
          requestedSchema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
            },
            required: ['name'],
          },
        },
      };

      transportInstance.onmessage?.(elicitationRequest);

      await Promise.resolve();
      await Promise.resolve();

      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({
          params: {
            message: elicitationRequest.params.message,
            requestedSchema: elicitationRequest.params.requestedSchema,
          },
        }),
      );

      const elicitationResponse = sendSpy.mock.calls.find(
        ([message]) =>
          'result' in message && message.id === elicitationRequest.id,
      );

      expect(elicitationResponse?.[0]).toMatchObject({
        jsonrpc: '2.0',
        id: elicitationRequest.id,
        result: {
          action: 'accept',
          content: {
            name: 'octocat',
          },
        },
      });
    });
  });

  describe('ping support', () => {
    it('should respond to ping requests with an empty result per MCP spec', async () => {
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      });

      const transportInstance = createMockTransport.mock.results.at(-1)
        ?.value as MockMCPTransport;
      const sendSpy = vi.spyOn(transportInstance, 'send');

      const pingRequest = {
        jsonrpc: '2.0' as const,
        id: 99,
        method: 'ping' as const,
      };

      transportInstance.onmessage?.(pingRequest);

      await Promise.resolve();
      await Promise.resolve();

      const pingResponse = sendSpy.mock.calls.find(
        ([message]) => 'id' in message && message.id === 99,
      );

      expect(pingResponse?.[0]).toMatchObject({
        jsonrpc: '2.0',
        id: 99,
        result: {},
      });
    });
  });

  it('should use onUncaughtError callback if provided', async () => {
    const onUncaughtError = vi.fn();
    const mockTransport = new MockMCPTransport({
      sendError: true,
    });
    createMockTransport.mockImplementation(() => mockTransport);
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
      onUncaughtError,
    });
    expect(onUncaughtError).toHaveBeenCalled();
  });

  it('should support custom transports', async () => {
    const mockTransport = new MockMCPTransport();
    client = await createMCPClient({
      transport: mockTransport,
    });
    const tools = await client.tools({
      schemas: {
        'mock-tool': {
          inputSchema: z.object({
            foo: z.string(),
          }),
        },
      },
    });
    expect(tools).toHaveProperty('mock-tool');
    const tool = tools['mock-tool'];

    type ToolParams = Parameters<typeof tool.execute>[0];
    expectTypeOf<ToolParams>().toEqualTypeOf<{ foo: string }>();

    const result = await tool.execute(
      { foo: 'bar' },
      {
        messages: [],
        toolCallId: '1',
        context: {},
      },
    );

    expectTypeOf<
      Exclude<typeof result, AsyncIterable<any>>
    >().toEqualTypeOf<CallToolResult>();
  });

  it('should throw if transport is missing required methods', async () => {
    // Because isCustomMcpTransport will return false, the client will fallback to createMcpTransport, but it will throw because the transport is invalid:
    const invalidTransport = {
      start: vi.fn(),
      close: vi.fn(),
    };
    // @ts-expect-error - invalid transport
    createMockTransport.mockImplementation(() => invalidTransport);
    await expect(
      // @ts-expect-error - invalid transport
      createMCPClient({ transport: invalidTransport }),
    ).rejects.toThrow();
  });

  it('should support zero-argument tools', async () => {
    client = await createMCPClient({
      transport: { type: 'sse', url: 'https://example.com/sse' },
    });
    const tools = await client.tools();
    const tool = tools['mock-tool-no-args'];
    expect(tool).toHaveProperty('inputSchema');
    expect(tool.inputSchema).toMatchObject({
      jsonSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    });

    const result = await tool.execute(
      {},
      { messages: [], toolCallId: '1', context: {} },
    );
    expect(result).toMatchInlineSnapshot(`
      {
        "content": [
          {
            "text": "Mock tool call result",
            "type": "text",
          },
        ],
        "isError": false,
      }
    `);
  });

  it('should use custom client version when provided', async () => {
    const mockTransport = new MockMCPTransport();
    let capturedClientInfo: { name: string; version: string } | undefined;

    const originalSend = mockTransport.send.bind(mockTransport);
    mockTransport.send = vi.fn(async (message: JSONRPCRequest) => {
      if (message.method === 'initialize' && message.params) {
        capturedClientInfo = message.params.clientInfo as Configuration;
      }
      return originalSend(message);
    });

    client = await createMCPClient({
      transport: mockTransport,
      version: '2.5.0',
    });

    expect(capturedClientInfo).toBeDefined();
    expect(capturedClientInfo?.version).toBe('2.5.0');
  });

  it('should use clientName for client info when provided', async () => {
    const mockTransport = new MockMCPTransport();
    let capturedClientInfo: { name: string; version: string } | undefined;

    const originalSend = mockTransport.send.bind(mockTransport);
    mockTransport.send = vi.fn(async (message: JSONRPCRequest) => {
      if (message.method === 'initialize' && message.params) {
        capturedClientInfo = message.params.clientInfo as Configuration;
      }
      return originalSend(message);
    });

    client = await createMCPClient({
      transport: mockTransport,
      clientName: 'CustomMCPClient',
    });

    expect(capturedClientInfo).toBeDefined();
    expect(capturedClientInfo?.name).toBe('CustomMCPClient');
  });

  it('should prefer clientName over deprecated name for client info', async () => {
    const mockTransport = new MockMCPTransport();
    let capturedClientInfo: { name: string; version: string } | undefined;

    const originalSend = mockTransport.send.bind(mockTransport);
    mockTransport.send = vi.fn(async (message: JSONRPCRequest) => {
      if (message.method === 'initialize' && message.params) {
        capturedClientInfo = message.params.clientInfo as Configuration;
      }
      return originalSend(message);
    });

    client = await createMCPClient({
      transport: mockTransport,
      clientName: 'CustomMCPClient',
      name: 'DeprecatedMCPServer',
    });

    expect(capturedClientInfo).toBeDefined();
    expect(capturedClientInfo?.name).toBe('CustomMCPClient');
  });

  it('should use default version when not provided', async () => {
    const mockTransport = new MockMCPTransport();
    let capturedClientInfo: { name: string; version: string } | undefined;

    const originalSend = mockTransport.send.bind(mockTransport);
    mockTransport.send = vi.fn(async (message: JSONRPCRequest) => {
      if (message.method === 'initialize' && message.params) {
        capturedClientInfo = message.params.clientInfo as Configuration;
      }
      return originalSend(message);
    });

    client = await createMCPClient({
      transport: mockTransport,
    });

    expect(capturedClientInfo).toBeDefined();
    expect(capturedClientInfo?.version).toBe('1.0.0');
  });

  describe('outputSchema support', () => {
    it('should convert a scalar returned by execute with an outputSchema', async () => {
      client = await createMCPClient({
        transport: new MockMCPTransport({
          toolCallResults: {
            'mock-tool': { content: [{ type: 'text', text: '7' }] },
          },
        }),
      });
      const tools = await client.tools({
        schemas: {
          'mock-tool': {
            inputSchema: z.object({}),
            outputSchema: z.number(),
          },
        },
      });
      const tool: Tool = tools['mock-tool'];

      const output = await tool.execute!(
        {},
        { messages: [], toolCallId: '1', context: {} },
      );

      expect(output).toBe(7);
      expect(
        await tool.toModelOutput!({ toolCallId: '1', input: {}, output }),
      ).toEqual({ type: 'json', value: 7 });
    });

    it('should return typed output when outputSchema is provided with structuredContent', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'weather-tool',
            description: 'Get weather data',
            inputSchema: {
              type: 'object',
              properties: {
                location: { type: 'string' },
              },
            },
            outputSchema: {
              type: 'object',
              properties: {
                temperature: { type: 'number' },
                conditions: { type: 'string' },
              },
            },
          },
        ],
        toolCallResults: {
          'weather-tool': {
            structuredContent: {
              temperature: 22.5,
              conditions: 'Sunny',
            },
          } as unknown as CallToolResult,
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'weather-tool': {
            inputSchema: z.object({
              location: z.string(),
            }),
            outputSchema: z.object({
              temperature: z.number(),
              conditions: z.string(),
            }),
          },
        },
      });

      const tool = tools['weather-tool'];

      type ToolInput = Parameters<typeof tool.execute>[0];
      expectTypeOf<ToolInput>().toEqualTypeOf<{ location: string }>();

      const result = await tool.execute(
        { location: 'New York' },
        { messages: [], toolCallId: '1', context: {} },
      );

      expectTypeOf<Exclude<typeof result, AsyncIterable<any>>>().toEqualTypeOf<{
        temperature: number;
        conditions: string;
      }>();

      expect(result).toEqual({
        temperature: 22.5,
        conditions: 'Sunny',
      });
    });

    it('should fallback to parsing text content when structuredContent is not present', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'json-tool',
            description: 'Returns JSON data',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'json-tool': {
            content: [
              {
                type: 'text',
                text: '{"value": 42, "name": "test"}',
              },
            ],
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'json-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              value: z.number(),
              name: z.string(),
            }),
          },
        },
      });

      const result = await tools['json-tool'].execute(
        {},
        { messages: [], toolCallId: '1', context: {} },
      );

      expect(result).toEqual({
        value: 42,
        name: 'test',
      });
    });

    it('should return CallToolResult when outputSchema is not provided', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'untyped-tool',
            description: 'Returns untyped data',
            inputSchema: {
              type: 'object',
              properties: {
                input: { type: 'string' },
              },
            },
          },
        ],
        toolCallResults: {
          'untyped-tool': {
            content: [
              {
                type: 'text',
                text: 'Some text result',
              },
            ],
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'untyped-tool': {
            inputSchema: z.object({
              input: z.string(),
            }),
            // No outputSchema - should return CallToolResult
          },
        },
      });

      const tool = tools['untyped-tool'];

      const result = await tool.execute(
        { input: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      );

      expectTypeOf<
        Exclude<typeof result, AsyncIterable<any>>
      >().toEqualTypeOf<CallToolResult>();

      expect(result).toEqual({
        content: [
          {
            type: 'text',
            text: 'Some text result',
          },
        ],
        isError: false,
      });
    });

    it('should throw error when structuredContent does not match outputSchema', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'bad-output-tool',
            description: 'Returns mismatched data',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'bad-output-tool': {
            content: [
              {
                type: 'text',
                text: '{"wrong": "data"}',
              },
            ],
            structuredContent: {
              wrong: 'data',
            },
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'bad-output-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              expected: z.number(),
            }),
          },
        },
      });

      await expect(
        tools['bad-output-tool'].execute(
          {},
          { messages: [], toolCallId: '1', context: {} },
        ),
      ).rejects.toThrow(MCPClientError);
    });

    it('should throw error when text content is not valid JSON but outputSchema is provided', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'invalid-json-tool',
            description: 'Returns invalid JSON',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'invalid-json-tool': {
            content: [
              {
                type: 'text',
                text: 'not valid json',
              },
            ],
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'invalid-json-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              value: z.string(),
            }),
          },
        },
      });

      await expect(
        tools['invalid-json-tool'].execute(
          {},
          { messages: [], toolCallId: '1', context: {} },
        ),
      ).rejects.toThrow(MCPClientError);
    });

    it('should throw error when parsed JSON does not match outputSchema', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'mismatched-json-tool',
            description: 'Returns JSON that does not match schema',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'mismatched-json-tool': {
            content: [
              {
                type: 'text',
                text: '{"differentField": "value"}',
              },
            ],
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'mismatched-json-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              requiredField: z.string(),
            }),
          },
        },
      });

      await expect(
        tools['mismatched-json-tool'].execute(
          {},
          { messages: [], toolCallId: '1', context: {} },
        ),
      ).rejects.toThrow(MCPClientError);
    });

    it('should work with automatic schema discovery (no outputSchema)', async () => {
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
      });

      const tools = await client.tools(); // automatic schema discovery

      const result = await tools['mock-tool'].execute(
        { foo: 'bar' },
        { messages: [], toolCallId: '1', context: {} },
      );

      // With automatic discovery, result is CallToolResult
      expectTypeOf<
        Exclude<typeof result, AsyncIterable<any>>
      >().toEqualTypeOf<CallToolResult>();
      expect(result).toMatchObject({
        content: [{ type: 'text', text: 'Mock tool call result' }],
      });
    });

    it('should handle complex nested outputSchema', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'complex-tool',
            description: 'Returns complex nested data',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'complex-tool': {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  users: [
                    { id: 1, name: 'Alice' },
                    { id: 2, name: 'Bob' },
                  ],
                  metadata: {
                    total: 2,
                    page: 1,
                  },
                }),
              },
            ],
            structuredContent: {
              users: [
                { id: 1, name: 'Alice' },
                { id: 2, name: 'Bob' },
              ],
              metadata: {
                total: 2,
                page: 1,
              },
            },
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'complex-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              users: z.array(
                z.object({
                  id: z.number(),
                  name: z.string(),
                }),
              ),
              metadata: z.object({
                total: z.number(),
                page: z.number(),
              }),
            }),
          },
        },
      });

      const result = await tools['complex-tool'].execute(
        {},
        { messages: [], toolCallId: '1', context: {} },
      );

      expect(result).toEqual({
        users: [
          { id: 1, name: 'Alice' },
          { id: 2, name: 'Bob' },
        ],
        metadata: {
          total: 2,
          page: 1,
        },
      });
    });

    it('should bypass outputSchema validation when isError is true', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'error-tool',
            description: 'A tool that can error',
            inputSchema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
            },
          },
        ],
        toolCallResults: {
          'error-tool': {
            content: [
              {
                type: 'text',
                text: 'Workflow with name "test" already exists',
              },
            ],
            isError: true,
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'error-tool': {
            inputSchema: z.object({
              name: z.string(),
            }),
            outputSchema: z.object({
              id: z.number(),
              status: z.string(),
            }),
          },
        },
      });

      const result = await tools['error-tool'].execute(
        { name: 'test' },
        { messages: [], toolCallId: '1', context: {} },
      );

      expect(result).toEqual({
        content: [
          {
            type: 'text',
            text: 'Workflow with name "test" already exists',
          },
        ],
        isError: true,
      });
    });

    it('should bypass outputSchema validation for isError with structuredContent', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'error-structured-tool',
            description: 'A tool that errors with structuredContent',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'error-structured-tool': {
            content: [
              {
                type: 'text',
                text: 'Something went wrong',
              },
            ],
            structuredContent: {
              error_code: 'DUPLICATE',
              message: 'Already exists',
            },
            isError: true,
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'error-structured-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              id: z.number(),
              status: z.string(),
            }),
          },
        },
      });

      const result = await tools['error-structured-tool'].execute(
        {},
        { messages: [], toolCallId: '1', context: {} },
      );

      expect(result).toEqual({
        content: [
          {
            type: 'text',
            text: 'Something went wrong',
          },
        ],
        structuredContent: {
          error_code: 'DUPLICATE',
          message: 'Already exists',
        },
        isError: true,
      });
    });

    it('should still validate outputSchema when isError is false', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'non-error-tool',
            description: 'Returns bad data without error flag',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
        toolCallResults: {
          'non-error-tool': {
            content: [
              {
                type: 'text',
                text: 'not valid json',
              },
            ],
            isError: false,
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'non-error-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              value: z.string(),
            }),
          },
        },
      });

      await expect(
        tools['non-error-tool'].execute(
          {},
          { messages: [], toolCallId: '1', context: {} },
        ),
      ).rejects.toThrow(MCPClientError);
    });

    it('should convert isError tool results to error model output while preserving outputSchema domain objects with isError', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'error-tool',
            description: 'Returns an MCP error',
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'domain-tool',
            description: 'Returns domain data containing an isError boolean',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        toolCallResults: {
          'error-tool': {
            content: [{ type: 'text', text: 'Upstream service unavailable' }],
            isError: true,
          },
          'domain-tool': {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ isError: true, code: 503 }),
              },
            ],
            structuredContent: { isError: true, code: 503 },
            isError: false,
          },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'error-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({ ok: z.boolean() }),
          },
          'domain-tool': {
            inputSchema: z.object({}),
            outputSchema: z.object({
              isError: z.boolean(),
              code: z.number(),
            }),
          },
        },
      });

      const errorTool: Tool = tools['error-tool'];
      const errorOutput = await tools['error-tool'].execute(
        {},
        { messages: [], toolCallId: '1', context: {} },
      );
      expect(
        await errorTool.toModelOutput!({
          toolCallId: '1',
          input: {},
          output: errorOutput,
        }),
      ).toEqual({
        type: 'error-text',
        value: 'Upstream service unavailable',
      });

      const domainTool: Tool = tools['domain-tool'];
      const domainOutput = await tools['domain-tool'].execute(
        {},
        { messages: [], toolCallId: '2', context: {} },
      );
      expect(
        await domainTool.toModelOutput!({
          toolCallId: '2',
          input: {},
          output: domainOutput,
        }),
      ).toEqual({
        type: 'json',
        value: { isError: true, code: 503 },
      });
    });
  });

  describe('tool annotations support', () => {
    it('should expose MCP tool annotations on dynamic and typed tools', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'annotated-tool',
            description: 'A tool with behavioral annotations',
            inputSchema: {
              type: 'object',
              properties: {},
            },
            annotations: {
              title: 'Annotated Tool',
              readOnlyHint: false,
              destructiveHint: true,
              idempotentHint: false,
              openWorldHint: true,
            },
          },
        ],
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const dynamicTools = await client.tools();
      const typedTools = await client.tools({
        schemas: {
          'annotated-tool': {
            inputSchema: z.object({}),
          },
        },
      });

      expect(dynamicTools['annotated-tool'].metadata).toEqual({
        clientName: 'ai-sdk-mcp-client',
        toolName: 'annotated-tool',
        title: 'Annotated Tool',
        annotations: {
          title: 'Annotated Tool',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: true,
        },
      });
      expect(typedTools['annotated-tool'].metadata).toEqual(
        dynamicTools['annotated-tool'].metadata,
      );
    });
  });

  describe('tool title support', () => {
    it('should use top-level title when provided (MCP spec-compliant)', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'titled-tool',
            title: 'My Tool Title',
            description: 'A tool with a title',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools();
      expect(tools['titled-tool'].title).toBe('My Tool Title');
      expect(tools['titled-tool'].metadata).toEqual({
        clientName: 'ai-sdk-mcp-client',
        title: 'My Tool Title',
        toolName: 'titled-tool',
      });
    });

    it('should fallback to annotations.title for backward compatibility', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'annotated-tool',
            description: 'A tool with title in annotations',
            inputSchema: {
              type: 'object',
              properties: {},
            },
            annotations: {
              title: 'Annotation Title',
            },
          },
        ],
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools();
      expect(tools['annotated-tool'].title).toBe('Annotation Title');
      expect(tools['annotated-tool'].metadata).toMatchObject({
        title: 'Annotation Title',
        toolName: 'annotated-tool',
      });
    });

    it('should prefer top-level title over annotations.title when both present', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'dual-title-tool',
            title: 'Top Level Title',
            description: 'A tool with both titles',
            inputSchema: {
              type: 'object',
              properties: {},
            },
            annotations: {
              title: 'Annotation Title',
            },
          },
        ],
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools();
      expect(tools['dual-title-tool'].title).toBe('Top Level Title');
    });

    it('should have undefined title when neither top-level nor annotations.title provided', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'no-title-tool',
            description: 'A tool without any title',
            inputSchema: {
              type: 'object',
              properties: {},
            },
          },
        ],
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools();
      expect(tools['no-title-tool'].title).toBeUndefined();
      expect(tools['no-title-tool'].metadata).toEqual({
        clientName: 'ai-sdk-mcp-client',
        toolName: 'no-title-tool',
      });
    });

    it('should pass title through to typed tools with schemas', async () => {
      const mockTransport = new MockMCPTransport({
        overrideTools: [
          {
            name: 'typed-titled-tool',
            title: 'Typed Tool Title',
            description: 'A typed tool with a title',
            inputSchema: {
              type: 'object',
              properties: {
                input: { type: 'string' },
              },
            },
          },
        ],
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      const tools = await client.tools({
        schemas: {
          'typed-titled-tool': {
            inputSchema: z.object({
              input: z.string(),
            }),
          },
        },
      });

      expect(tools['typed-titled-tool'].title).toBe('Typed Tool Title');
      expect(tools['typed-titled-tool'].metadata).toEqual({
        clientName: 'ai-sdk-mcp-client',
        title: 'Typed Tool Title',
        toolName: 'typed-titled-tool',
      });
    });
  });

  describe('protocol version negotiation', () => {
    it('should set protocolVersion on transport after successful init', async () => {
      const mockTransport = new MockMCPTransport();

      client = await createMCPClient({
        transport: mockTransport,
      });

      expect(mockTransport.protocolVersion).toBe(
        LATEST_LEGACY_PROTOCOL_VERSION,
      );
    });

    it('should set negotiated protocolVersion on transport when server downgrades', async () => {
      const mockTransport = new MockMCPTransport({
        initializeResult: {
          protocolVersion: '2025-06-18',
          serverInfo: { name: 'test-server', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });

      client = await createMCPClient({
        transport: mockTransport,
      });

      expect(mockTransport.protocolVersion).toBe('2025-06-18');
    });

    it('should support transports with getter-only protocolVersion and setProtocolVersion', async () => {
      const transport = new GetterOnlyProtocolVersionTransport('2025-06-18');

      client = await createMCPClient({
        transport,
      });

      expect(transport.protocolVersion).toBe('2025-06-18');
    });

    it('should discover a modern server and add metadata to requests', async () => {
      const transport = new ProtocolDiscoveryTransport();

      client = await createMCPClient({ transport });
      await client.listTools();

      expect(transport.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
      expect(client.serverInfo).toEqual({
        name: 'modern-test-server',
        version: '1.0.0',
      });
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual(['server/discover', 'tools/list']);

      for (const message of transport.sentMessages) {
        if (!('method' in message) || !('id' in message)) {
          continue;
        }

        expect(message.params?._meta).toMatchObject({
          'io.modelcontextprotocol/protocolVersion': LATEST_PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': {
            name: 'ai-sdk-mcp-client',
            version: '1.0.0',
          },
        });
      }
    });

    it('should fall back to legacy initialization for a legacy server', async () => {
      const transport = new ProtocolDiscoveryTransport('legacy');

      client = await createMCPClient({ transport });
      await client.listTools();

      expect(transport.protocolVersion).toBe(LATEST_LEGACY_PROTOCOL_VERSION);
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual([
        'server/discover',
        'initialize',
        'notifications/initialized',
        'tools/list',
      ]);

      const toolListRequest = transport.sentMessages.find(
        message => 'method' in message && message.method === 'tools/list',
      );
      expect(
        toolListRequest != null && 'params' in toolListRequest
          ? toolListRequest.params?._meta
          : undefined,
      ).toBeUndefined();
    });

    it('should fall back to legacy initialization when discovery gets no response', async () => {
      vi.useFakeTimers();
      const transport = new ProtocolDiscoveryTransport('silent');

      [client] = await Promise.all([
        createMCPClient({ transport }),
        vi.advanceTimersByTimeAsync(1000),
      ]);

      expect(transport.protocolVersion).toBe(LATEST_LEGACY_PROTOCOL_VERSION);
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual(['server/discover', 'initialize', 'notifications/initialized']);
    });

    it.each([
      { supported: [LATEST_LEGACY_PROTOCOL_VERSION, '2025-06-18'] },
      { supported: ['2025-06-18'] },
    ])(
      'should explain how to opt into legacy initialization for advertised versions $supported',
      async ({ supported }) => {
        const discoveryError = {
          code: -32022,
          message: 'Unsupported protocol version',
          data: { requested: LATEST_PROTOCOL_VERSION, supported },
        };
        const transport = new ProtocolDiscoveryTransport(
          'unsupported',
          true,
          discoveryError,
        );

        const error = await createMCPClient({ transport }).catch(
          error => error,
        );

        expect(error).toBeInstanceOf(MCPClientError);
        expect(error.message).toContain(
          `rejected protocol version ${LATEST_PROTOCOL_VERSION}`,
        );
        for (const version of supported) {
          expect(error.message).toContain(version);
        }
        expect(error.message).toContain('protocolVersionDiscovery: false');
        expect(error.message).toContain('legacy');
        expect(error.code).toBe(discoveryError.code);
        expect(error.data).toBe(discoveryError.data);
        expect(error.cause).toBeInstanceOf(MCPClientError);
        expect(error.cause).toMatchObject(discoveryError);
        expect(error.cause.cause).toBe(discoveryError);
        expect(
          transport.sentMessages.map(message =>
            'method' in message ? message.method : undefined,
          ),
        ).toEqual(['server/discover']);
      },
    );

    it.each([
      { name: 'missing data', data: undefined },
      { name: 'null data', data: null },
      { name: 'missing supported versions', data: {} },
      {
        name: 'non-array supported versions',
        data: { supported: '2025-06-18' },
      },
      {
        name: 'non-string supported versions',
        data: { supported: ['2025-06-18', null] },
      },
      { name: 'empty supported versions', data: { supported: [] } },
      {
        name: 'no mutually supported versions',
        data: { supported: ['2099-01-01'] },
      },
      {
        name: 'the rejected modern version is supported',
        data: { supported: [LATEST_PROTOCOL_VERSION, '2025-06-18'] },
      },
    ])('should preserve a version error with $name', async ({ data }) => {
      const discoveryError = {
        code: -32022,
        message: 'Unsupported protocol version',
        data,
      };
      const transport = new ProtocolDiscoveryTransport(
        'unsupported',
        true,
        discoveryError,
      );

      await expect(createMCPClient({ transport })).rejects.toMatchObject({
        ...discoveryError,
        cause: discoveryError,
      });
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual(['server/discover']);
    });

    it.each([-32020, -32021])(
      'should preserve modern protocol error %s even when legacy versions are advertised',
      async code => {
        const discoveryError = {
          code,
          message: 'Modern protocol error',
          data: { supported: ['2025-06-18'] },
        };
        const transport = new ProtocolDiscoveryTransport(
          'unsupported',
          true,
          discoveryError,
        );

        await expect(createMCPClient({ transport })).rejects.toMatchObject({
          ...discoveryError,
          cause: discoveryError,
        });
        expect(
          transport.sentMessages.map(message =>
            'method' in message ? message.method : undefined,
          ),
        ).toEqual(['server/discover']);
      },
    );

    it('should skip discovery and initialize when protocolVersionDiscovery is false', async () => {
      const transport = new ProtocolDiscoveryTransport('unsupported', false);

      client = await createMCPClient({
        transport,
        protocolVersionDiscovery: false,
      });
      await expect(client.listTools()).resolves.toEqual({ tools: [] });

      expect(transport.protocolVersion).toBe(LATEST_LEGACY_PROTOCOL_VERSION);
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual(['initialize', 'notifications/initialized', 'tools/list']);
    });

    it('should require resultType from modern servers', async () => {
      const transport = new ProtocolDiscoveryTransport('modern', false);

      client = await createMCPClient({ transport });

      await expect(client.listTools()).rejects.toThrow(
        'Modern MCP result is missing resultType',
      );
    });
  });

  describe('incoming notifications', () => {
    it('should dispatch notifications to registered handlers, support unsubscribe, and ignore notifications without handlers', async () => {
      const onUncaughtError = vi.fn();
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
        onUncaughtError,
      });

      const transportInstance = createMockTransport.mock.results.at(-1)
        ?.value as MockMCPTransport;
      const sendSpy = vi.spyOn(transportInstance, 'send');

      // Notification with no registered handlers is safely ignored
      transportInstance.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/unknown',
        params: { detail: 'ignored' },
      });
      expect(onUncaughtError).not.toHaveBeenCalled();
      expect(sendSpy).not.toHaveBeenCalled();

      const receivedFirst: unknown[] = [];
      const receivedSecond: unknown[] = [];
      const unsubscribeFirst = client.onNotification(notification => {
        receivedFirst.push(notification);
      });
      client.onNotification(notification => {
        receivedSecond.push(notification);
      });

      const firstNotification = {
        jsonrpc: '2.0' as const,
        method: 'notifications/tools/list_changed',
      };
      transportInstance.onmessage?.(firstNotification);

      expect(receivedFirst).toEqual([firstNotification]);
      expect(receivedSecond).toEqual([firstNotification]);

      unsubscribeFirst();

      const secondNotification = {
        jsonrpc: '2.0' as const,
        method: 'notifications/resources/updated',
        params: { uri: 'file:///demo.txt' },
      };
      transportInstance.onmessage?.(secondNotification);

      expect(receivedFirst).toEqual([firstNotification]);
      expect(receivedSecond).toEqual([firstNotification, secondNotification]);
      expect(sendSpy).not.toHaveBeenCalled();
      expect(onUncaughtError).not.toHaveBeenCalled();
    });

    it('should forward sync and async notification handler errors to onUncaughtError without breaking other handlers', async () => {
      const onUncaughtError = vi.fn();
      client = await createMCPClient({
        transport: { type: 'sse', url: 'https://example.com/sse' },
        onUncaughtError,
      });

      const transportInstance = createMockTransport.mock.results.at(-1)
        ?.value as MockMCPTransport;

      const syncError = new Error('sync notification failure');
      const asyncError = new Error('async notification failure');
      const healthyHandler = vi.fn();

      client.onNotification(() => {
        throw syncError;
      });
      client.onNotification(async () => {
        throw asyncError;
      });
      client.onNotification(healthyHandler);

      const notification = {
        jsonrpc: '2.0' as const,
        method: 'notifications/message',
        params: { level: 'info', data: 'hello' },
      };
      transportInstance.onmessage?.(notification);

      await vi.waitFor(() => {
        expect(onUncaughtError).toHaveBeenCalledTimes(2);
      });
      expect(onUncaughtError).toHaveBeenCalledWith(syncError);
      expect(onUncaughtError).toHaveBeenCalledWith(asyncError);
      expect(healthyHandler).toHaveBeenCalledWith(notification);
    });
  });

  describe('request cancellation', () => {
    it('should send notifications/cancelled on abort and timeout when transport enables sendsCancellationNotification', async () => {
      const transport = Object.assign(new HangingToolCallTransport(), {
        sendsCancellationNotification: true as const,
      });
      client = await createMCPClient({ transport });

      const abortController = new AbortController();
      const abortedCall = client.callTool({
        name: 'hanging-tool',
        arguments: {},
        options: { signal: abortController.signal },
      });

      const abortedRequest = transport.sentMessages.find(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'tools/call',
      );
      expect(abortedRequest).toBeDefined();

      abortController.abort(new Error('user cancelled'));
      await expect(abortedCall).rejects.toThrow('Request was aborted');

      await vi.waitFor(() => {
        expect(transport.sentMessages).toContainEqual({
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: {
            requestId: abortedRequest!.id,
            reason: 'user cancelled',
          },
        });
      });

      const timedOutCall = client.callTool({
        name: 'hanging-tool',
        arguments: {},
        options: { timeout: 10 },
      });

      const timedOutRequest = transport.sentMessages.findLast(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'tools/call',
      );
      expect(timedOutRequest).toBeDefined();

      await expect(timedOutCall).rejects.toThrow(
        'Request timed out after 10ms',
      );

      await vi.waitFor(() => {
        expect(transport.sentMessages).toContainEqual({
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: {
            requestId: timedOutRequest!.id,
            reason: 'Request timed out after 10ms',
          },
        });
      });
    });

    it('should not send notifications/cancelled when sendsCancellationNotification is not enabled and should ignore late responses for cancelled requests', async () => {
      const transport = new HangingToolCallTransport();
      client = await createMCPClient({ transport });

      const abortController = new AbortController();
      const callPromise = client.callTool({
        name: 'hanging-tool',
        arguments: {},
        options: { signal: abortController.signal },
      });

      const sentRequest = transport.sentMessages.find(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'tools/call',
      );
      expect(sentRequest).toBeDefined();

      abortController.abort('stop');
      await expect(callPromise).rejects.toThrow('Request was aborted');

      expect(
        transport.sentMessages.some(
          message =>
            'method' in message && message.method === 'notifications/cancelled',
        ),
      ).toBe(false);

      // Late response for the cancelled request ID is silently ignored
      expect(() => {
        transport.onmessage?.({
          jsonrpc: '2.0',
          id: sentRequest!.id,
          result: { content: [{ type: 'text', text: 'late' }] },
        });
      }).not.toThrow();

      // Truly unknown message ID still throws a protocol error
      expect(() => {
        transport.onmessage?.({
          jsonrpc: '2.0',
          id: 999999,
          result: { content: [{ type: 'text', text: 'unknown' }] },
        });
      }).toThrow(
        'Protocol error: Received a response for an unknown message ID',
      );
    });

    it('should not retain cancelled request tombstones when dropsAbortedResponses is true', async () => {
      const transport = Object.assign(new HangingToolCallTransport(), {
        dropsAbortedResponses: true as const,
      });
      client = await createMCPClient({ transport });

      const abortController = new AbortController();
      const callPromise = client.callTool({
        name: 'hanging-tool',
        arguments: {},
        options: { signal: abortController.signal },
      });

      const sentRequest = transport.sentMessages.find(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'tools/call',
      );
      expect(sentRequest).toBeDefined();

      abortController.abort('stop');
      await expect(callPromise).rejects.toThrow('Request was aborted');

      // Transport guarantees no late response arrives, so no tombstone is kept
      expect(() => {
        transport.onmessage?.({
          jsonrpc: '2.0',
          id: sentRequest!.id,
          result: { content: [{ type: 'text', text: 'late' }] },
        });
      }).toThrow(
        'Protocol error: Received a response for an unknown message ID',
      );
    });

    it('should bound and expire cancelled request tombstones', async () => {
      vi.useFakeTimers();
      try {
        const transport = new HangingToolCallTransport();
        client = await createMCPClient({ transport });

        const cancelledIds: Array<string | number> = [];
        for (let i = 0; i < 1025; i++) {
          const abortController = new AbortController();
          const callPromise = client.callTool({
            name: 'hanging-tool',
            arguments: {},
            options: { signal: abortController.signal },
          });
          const sentRequest = transport.sentMessages.at(-1) as JSONRPCRequest;
          cancelledIds.push(sentRequest.id);
          abortController.abort('stop');
          await expect(callPromise).rejects.toThrow('Request was aborted');
        }

        // Oldest tombstone was evicted once the 1024 cap was exceeded
        expect(() => {
          transport.onmessage?.({
            jsonrpc: '2.0',
            id: cancelledIds[0],
            result: { content: [{ type: 'text', text: 'evicted' }] },
          });
        }).toThrow(
          'Protocol error: Received a response for an unknown message ID',
        );

        // Most recent tombstone is still tracked
        expect(() => {
          transport.onmessage?.({
            jsonrpc: '2.0',
            id: cancelledIds[cancelledIds.length - 1],
            result: { content: [{ type: 'text', text: 'recent' }] },
          });
        }).not.toThrow();

        // Remaining tombstones expire after the 60s TTL
        vi.advanceTimersByTime(60_001);
        expect(() => {
          transport.onmessage?.({
            jsonrpc: '2.0',
            id: cancelledIds[cancelledIds.length - 2],
            result: { content: [{ type: 'text', text: 'expired' }] },
          });
        }).toThrow(
          'Protocol error: Received a response for an unknown message ID',
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('progress notifications', () => {
    it.each(['modern', 'legacy'] as const)(
      'should attach _meta.progressToken in %s era, route matching notifications, and ignore unknown or completed tokens',
      async era => {
        const transport = new ProtocolDiscoveryTransport(era);
        const onUncaughtError = vi.fn();
        client = await createMCPClient({ transport, onUncaughtError });

        const globalNotifications: unknown[] = [];
        client.onNotification(notification => {
          globalNotifications.push(notification);
        });

        const progressEvents: unknown[] = [];
        const callPromise = client.callTool({
          name: 'progress-tool',
          arguments: { task: 'demo' },
          options: {
            onProgress: progress => {
              progressEvents.push(progress);
            },
          },
        });

        const sentRequest = transport.sentMessages.find(
          (message): message is JSONRPCRequest =>
            'method' in message &&
            'id' in message &&
            message.method === 'tools/call',
        );
        expect(sentRequest).toBeDefined();
        expect(sentRequest?.params?._meta).toMatchObject({
          progressToken: sentRequest?.id,
          ...(era === 'modern'
            ? {
                'io.modelcontextprotocol/protocolVersion':
                  LATEST_PROTOCOL_VERSION,
              }
            : {}),
        });

        const progressToken = sentRequest!.id;

        // Matching progress notification is routed to onProgress and onNotification
        transport.onmessage?.({
          jsonrpc: '2.0',
          method: 'notifications/progress',
          params: {
            progressToken,
            progress: 1,
            total: 2,
            message: 'halfway',
          },
        });

        // Unknown token is ignored by progress handler without error
        transport.onmessage?.({
          jsonrpc: '2.0',
          method: 'notifications/progress',
          params: {
            progressToken: 'unknown-token',
            progress: 1,
          },
        });

        // Complete the tool call
        transport.onmessage?.({
          jsonrpc: '2.0',
          id: sentRequest!.id,
          result: {
            ...(era === 'modern' ? { resultType: 'complete' } : {}),
            content: [{ type: 'text', text: 'done' }],
          },
        });

        await expect(callPromise).resolves.toMatchObject({
          content: [{ type: 'text', text: 'done' }],
        });

        // Late progress for already-completed token is ignored
        transport.onmessage?.({
          jsonrpc: '2.0',
          method: 'notifications/progress',
          params: {
            progressToken,
            progress: 2,
            total: 2,
            message: 'too-late',
          },
        });

        expect(progressEvents).toEqual([
          {
            progressToken,
            progress: 1,
            total: 2,
            message: 'halfway',
          },
        ]);
        expect(globalNotifications).toHaveLength(3);
        expect(onUncaughtError).not.toHaveBeenCalled();
      },
    );

    it('should reset timeout on matching progress updates on modern callTool while enforcing maxTotalTimeout', async () => {
      vi.useFakeTimers();
      const transport = new ProtocolDiscoveryTransport('modern');
      client = await createMCPClient({ transport });

      // 1. Progress resets timeout so a call longer than `timeout` succeeds
      const receivedProgress: number[] = [];
      const succeedingCall = client.callTool({
        name: 'long-tool',
        options: {
          timeout: 100,
          maxTotalTimeout: 350,
          resetTimeoutOnProgress: true,
          onProgress: progress => {
            receivedProgress.push(progress.progress);
          },
        },
      });

      const firstRequest = transport.sentMessages.findLast(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'tools/call',
      );
      expect(firstRequest).toBeDefined();

      await vi.advanceTimersByTimeAsync(70);
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/progress',
        params: { progressToken: firstRequest!.id, progress: 1, total: 3 },
      });

      await vi.advanceTimersByTimeAsync(70);
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/progress',
        params: { progressToken: firstRequest!.id, progress: 2, total: 3 },
      });

      await vi.advanceTimersByTimeAsync(70);
      transport.onmessage?.({
        jsonrpc: '2.0',
        id: firstRequest!.id,
        result: {
          resultType: 'complete',
          content: [{ type: 'text', text: 'finished' }],
        },
      });

      await expect(succeedingCall).resolves.toMatchObject({
        content: [{ type: 'text', text: 'finished' }],
      });
      expect(receivedProgress).toEqual([1, 2]);

      // 2. Continuous progress still hits maxTotalTimeout
      const boundedCall = client.callTool({
        name: 'unbounded-tool',
        options: {
          timeout: 100,
          maxTotalTimeout: 250,
          resetTimeoutOnProgress: true,
          onProgress: () => {},
        },
      });
      const boundedRejection = expect(boundedCall).rejects.toSatisfy(
        error =>
          MCPClientError.isInstance(error) &&
          error.message === 'Request timed out after 250ms',
      );

      const secondRequest = transport.sentMessages.findLast(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'tools/call',
      );
      expect(secondRequest).toBeDefined();

      for (let step = 1; step <= 4; step++) {
        await vi.advanceTimersByTimeAsync(70);
        transport.onmessage?.({
          jsonrpc: '2.0',
          method: 'notifications/progress',
          params: { progressToken: secondRequest!.id, progress: step },
        });
      }

      await boundedRejection;

      // 3. Zero timeouts reject cleanly without sending
      const sentBeforeZero = transport.sentMessages.length;
      await expect(
        client.callTool({
          name: 'zero-timeout',
          options: {
            timeout: 0,
            resetTimeoutOnProgress: true,
            onProgress: () => {},
          },
        }),
      ).rejects.toThrow('Request timed out after 0ms');
      await expect(
        client.callTool({
          name: 'zero-max-timeout',
          options: {
            timeout: 100,
            maxTotalTimeout: 0,
            resetTimeoutOnProgress: true,
            onProgress: () => {},
          },
        }),
      ).rejects.toThrow('Request timed out after 0ms');
      expect(transport.sentMessages.length).toBe(sentBeforeZero);
    });
  });

  describe('subscriptions/listen', () => {
    it('should send subscriptions/listen, resolve on acknowledgment, demultiplex change notifications across concurrent subscriptions, and ignore unacknowledged events', async () => {
      vi.useFakeTimers();
      const transport = new ProtocolDiscoveryTransport('modern');
      const onUncaughtError = vi.fn();
      client = await createMCPClient({ transport, onUncaughtError });

      const globalNotifications: unknown[] = [];
      client.onNotification(notification => {
        globalNotifications.push(notification);
      });

      const sub1Events: unknown[] = [];
      const sub2Events: unknown[] = [];

      const sub1Promise = client.subscribe({
        notifications: {
          toolsListChanged: true,
          promptsListChanged: true,
          resourcesListChanged: true,
          resourceSubscriptions: ['file:///a.txt', 'file:///b.txt'],
        },
        onNotification: notification => {
          sub1Events.push(notification);
        },
        options: { timeout: 100 },
      });

      const sub2Promise = client.subscribe({
        notifications: {
          resourcesListChanged: true,
          resourceSubscriptions: ['file:///c.txt'],
        },
        onNotification: notification => {
          sub2Events.push(notification);
        },
      });

      const listenRequests = transport.sentMessages.filter(
        (message): message is JSONRPCRequest =>
          'method' in message &&
          'id' in message &&
          message.method === 'subscriptions/listen',
      );
      expect(listenRequests).toHaveLength(2);
      expect(listenRequests[0].params).toMatchObject({
        notifications: {
          toolsListChanged: true,
          promptsListChanged: true,
          resourcesListChanged: true,
          resourceSubscriptions: ['file:///a.txt', 'file:///b.txt'],
        },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': LATEST_PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': {
            name: 'ai-sdk-mcp-client',
            version: '1.0.0',
          },
        },
      });

      const sub1Id = listenRequests[0].id as number;
      const sub2Id = listenRequests[1].id as number;

      // Change notification before acknowledgment must not reach subscription callback
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
        params: {
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
        },
      });
      expect(sub1Events).toEqual([]);
      expect(onUncaughtError).toHaveBeenCalledTimes(1);

      // Acknowledge sub2 first (interleaved), then sub1 with honored subset
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: {
            resourcesListChanged: true,
            resourceSubscriptions: ['file:///c.txt'],
          },
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub2Id },
        },
      });
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: {
            toolsListChanged: true,
            promptsListChanged: true,
            resourcesListChanged: true,
            resourceSubscriptions: ['file:///a.txt'],
          },
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
        },
      });

      const [sub1, sub2] = await Promise.all([sub1Promise, sub2Promise]);
      expect(sub1.id).toBe(sub1Id);
      expect(sub1.notifications).toEqual({
        toolsListChanged: true,
        promptsListChanged: true,
        resourcesListChanged: true,
        resourceSubscriptions: ['file:///a.txt'],
      });
      expect(sub2.id).toBe(sub2Id);
      expect(sub2.notifications).toEqual({
        resourcesListChanged: true,
        resourceSubscriptions: ['file:///c.txt'],
      });

      // Advancing past initial ack timeout must not kill an already-acknowledged stream
      await vi.advanceTimersByTimeAsync(500);

      // Deliver all four change notification types across both subscriptions
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
        params: {
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
        },
      });
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/prompts/list_changed',
        params: {
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
        },
      });
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/resources/list_changed',
        params: {
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub2Id },
        },
      });
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/resources/updated',
        params: {
          uri: 'file:///a.txt',
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
        },
      });
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/resources/updated',
        params: {
          uri: 'file:///c.txt',
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub2Id },
        },
      });

      expect(sub1Events).toEqual([
        {
          method: 'notifications/tools/list_changed',
          params: {
            _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
          },
        },
        {
          method: 'notifications/prompts/list_changed',
          params: {
            _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
          },
        },
        {
          method: 'notifications/resources/updated',
          params: {
            uri: 'file:///a.txt',
            _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
          },
        },
      ]);
      expect(sub2Events).toEqual([
        {
          method: 'notifications/resources/list_changed',
          params: {
            _meta: { 'io.modelcontextprotocol/subscriptionId': sub2Id },
          },
        },
        {
          method: 'notifications/resources/updated',
          params: {
            uri: 'file:///c.txt',
            _meta: { 'io.modelcontextprotocol/subscriptionId': sub2Id },
          },
        },
      ]);
      // Global onNotification observes all incoming notifications (1 early + 2 ack + 5 change)
      expect(globalNotifications).toHaveLength(8);

      // Graceful close via SubscriptionsListenResultResponse
      transport.onmessage?.({
        jsonrpc: '2.0',
        id: sub1Id,
        result: {
          resultType: 'complete',
          _meta: { 'io.modelcontextprotocol/subscriptionId': sub1Id },
        },
      });
      await expect(sub1.closed).resolves.toEqual({ graceful: true });

      await sub2.close();
      await expect(sub2.closed).resolves.toEqual({
        graceful: false,
        reason: 'Subscription closed by client',
      });
    });

    it('should handle server cancellation, abrupt disconnect, client close on stdio and HTTP, and legacy rejection', async () => {
      // 1. Legacy protocol era rejects subscriptions/listen
      const legacyTransport = new ProtocolDiscoveryTransport('legacy');
      const legacyClient = await createMCPClient({
        transport: legacyTransport,
      });
      await expect(
        legacyClient.subscribe({
          notifications: { toolsListChanged: true },
          onNotification: () => {},
        }),
      ).rejects.toThrow(
        'subscriptions/listen requires MCP protocol version 2026-07-28',
      );
      await legacyClient.close();

      // 2. Stdio-style transport: server cancellation, client close, and abrupt disconnect
      const transport = new ProtocolDiscoveryTransport('modern');
      transport.sendsCancellationNotification = true;
      const onUncaughtError = vi.fn();
      client = await createMCPClient({ transport, onUncaughtError });

      // 2a. Server cancels acknowledged subscription via notifications/cancelled
      const cancelledSubPromise = client.subscribe({
        notifications: { toolsListChanged: true },
        onNotification: () => {},
      });
      const cancelledReq = transport.sentMessages.at(-1) as JSONRPCRequest;
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { toolsListChanged: true },
          _meta: { 'io.modelcontextprotocol/subscriptionId': cancelledReq.id },
        },
      });
      const cancelledSub = await cancelledSubPromise;

      // Unknown cancellation ID is ignored cleanly
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 999999, reason: 'unknown' },
      });

      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: cancelledReq.id, reason: 'server shutdown' },
      });
      await expect(cancelledSub.closed).resolves.toEqual({
        graceful: false,
        reason: 'server shutdown',
      });

      // 2b. Client subscription.close() is idempotent, aborts per-subscription signal, and sends notifications/cancelled
      const clientClosedPromise = client.subscribe({
        notifications: { promptsListChanged: true },
        onNotification: () => {},
      });
      const clientClosedReq = transport.sentMessages.at(-1) as JSONRPCRequest;
      const subSignal = transport.sentSignals.get(clientClosedReq.id);
      expect(subSignal?.aborted).toBe(false);

      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { promptsListChanged: true },
          _meta: {
            'io.modelcontextprotocol/subscriptionId': clientClosedReq.id,
          },
        },
      });
      const clientClosedSub = await clientClosedPromise;
      await clientClosedSub.close();
      await clientClosedSub.close();

      expect(subSignal?.aborted).toBe(true);
      await expect(clientClosedSub.closed).resolves.toEqual({
        graceful: false,
        reason: 'Subscription closed by client',
      });
      const cancelNotifications = transport.sentMessages.filter(
        message =>
          'method' in message &&
          !('id' in message) &&
          message.method === 'notifications/cancelled',
      );
      expect(cancelNotifications).toEqual([
        {
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: {
            requestId: clientClosedReq.id,
            reason: 'Subscription closed by client',
          },
        },
      ]);

      // 2c. Response received before acknowledgment rejects subscribe()
      const prematurePromise = client.subscribe({
        notifications: { toolsListChanged: true },
        onNotification: () => {},
      });
      const prematureReq = transport.sentMessages.at(-1) as JSONRPCRequest;
      transport.onmessage?.({
        jsonrpc: '2.0',
        id: prematureReq.id,
        result: { resultType: 'complete' },
      });
      await expect(prematurePromise).rejects.toThrow(
        'Server closed subscription before sending acknowledgment',
      );

      // 2d. Abrupt transport disconnect resolves closed with { graceful: false, error }
      const disconnectSubPromise = client.subscribe({
        notifications: { resourcesListChanged: true },
        onNotification: () => {},
      });
      const disconnectReq = transport.sentMessages.at(-1) as JSONRPCRequest;
      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { resourcesListChanged: true },
          _meta: {
            'io.modelcontextprotocol/subscriptionId': disconnectReq.id,
          },
        },
      });
      const disconnectSub = await disconnectSubPromise;

      transport.onclose?.();
      const disconnectResult = await disconnectSub.closed;
      expect(disconnectResult.graceful).toBe(false);
      expect(MCPClientError.isInstance(disconnectResult.error)).toBe(true);
      expect(onUncaughtError).not.toHaveBeenCalled();

      // 3. HTTP-style transport: client.close() aborts SSE without sending notifications/cancelled
      const httpTransport = new ProtocolDiscoveryTransport('modern');
      const httpClient = await createMCPClient({ transport: httpTransport });
      const httpSubPromise = httpClient.subscribe({
        notifications: { toolsListChanged: true },
        onNotification: () => {},
      });
      const httpReq = httpTransport.sentMessages.at(-1) as JSONRPCRequest;
      const httpSubSignal = httpTransport.sentSignals.get(httpReq.id);
      httpTransport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { toolsListChanged: true },
          _meta: { 'io.modelcontextprotocol/subscriptionId': httpReq.id },
        },
      });
      const httpSub = await httpSubPromise;
      await httpSub.close();
      expect(httpSubSignal?.aborted).toBe(true);
      expect(
        httpTransport.sentMessages.some(
          m => 'method' in m && m.method === 'notifications/cancelled',
        ),
      ).toBe(false);
      await httpClient.close();
    });

    it('should abort the underlying subscription transport signal on graceful server completion', async () => {
      const transport = new ProtocolDiscoveryTransport('modern');
      client = await createMCPClient({ transport });

      const subPromise = client.subscribe({
        notifications: { toolsListChanged: true },
        onNotification: () => {},
      });
      const req = transport.sentMessages.at(-1) as JSONRPCRequest;
      const subSignal = transport.sentSignals.get(req.id);
      expect(subSignal?.aborted).toBe(false);

      transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { toolsListChanged: true },
          _meta: { 'io.modelcontextprotocol/subscriptionId': req.id },
        },
      });
      const sub = await subPromise;

      // Server sends terminal result without closing the underlying stream
      transport.onmessage?.({
        jsonrpc: '2.0',
        id: req.id,
        result: {
          resultType: 'complete',
          _meta: { 'io.modelcontextprotocol/subscriptionId': req.id },
        },
      });

      await expect(sub.closed).resolves.toEqual({ graceful: true });
      expect(subSignal?.aborted).toBe(true);
    });
  });
});

describe('protocol discovery retry after slow stdio startup', () => {
  class SlowStartModernTransport implements MCPTransport {
    readonly supportsProtocolVersionDiscovery = true;
    readonly sentMessages: JSONRPCMessage[] = [];
    protocolVersion?: string;
    private discoverCalls = 0;

    constructor(
      private readonly advertisedVersions: string[] = [LATEST_PROTOCOL_VERSION],
    ) {}

    onmessage?: (message: JSONRPCMessage) => void;
    onclose?: () => void;
    onerror?: (error: Error) => void;

    async start(): Promise<void> {}

    async close(): Promise<void> {
      this.onclose?.();
    }

    setProtocolVersion(version: string): void {
      this.protocolVersion = version;
    }

    async send(message: JSONRPCMessage): Promise<void> {
      this.sentMessages.push(message);
      if (!('method' in message) || !('id' in message)) {
        return;
      }

      if (message.method === 'server/discover') {
        this.discoverCalls += 1;
        // The first probe is sent while the server is still starting and
        // goes unanswered until the client's discovery timeout fires.
        if (this.discoverCalls > 1) {
          this.onmessage?.({
            jsonrpc: '2.0',
            id: message.id,
            result: {
              resultType: 'complete',
              supportedVersions: [LATEST_PROTOCOL_VERSION],
              capabilities: { tools: {} },
              _meta: {
                'io.modelcontextprotocol/serverInfo': {
                  name: 'slow-modern-server',
                  version: '1',
                },
              },
            },
          });
        }
        return;
      }

      if (message.method === 'initialize') {
        this.onmessage?.({
          jsonrpc: '2.0',
          id: message.id,
          error: {
            code: -32022,
            message: 'Unsupported protocol version',
            data: {
              requested: message.params?.protocolVersion,
              supported: this.advertisedVersions,
            },
          },
        });
        return;
      }

      if (message.method === 'tools/list') {
        this.onmessage?.({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            resultType: 'complete',
            tools: [{ name: 'hello', inputSchema: { type: 'object' } }],
          },
        });
      }
    }
  }

  it('retries discovery when a slow modern server rejects legacy initialize with -32022', async () => {
    vi.useFakeTimers();
    const transport = new SlowStartModernTransport();

    try {
      const clientPromise = createMCPClient({ transport });
      await vi.advanceTimersByTimeAsync(1000);
      const client = await clientPromise;

      await client.listTools();
      expect(transport.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual([
        'server/discover',
        'initialize',
        'server/discover',
        'notifications/initialized',
        'tools/list',
      ]);
      await client.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry discovery when -32022 advertises only legacy versions', async () => {
    vi.useFakeTimers();
    const transport = new SlowStartModernTransport([
      LATEST_LEGACY_PROTOCOL_VERSION,
    ]);

    try {
      const clientPromise = createMCPClient({ transport });
      const failure = clientPromise.catch(error => error);
      await vi.advanceTimersByTimeAsync(1000);
      const error = await failure;

      expect(error).toBeInstanceOf(MCPClientError);
      expect(error.code).toBe(-32022);
      expect(
        transport.sentMessages.map(message =>
          'method' in message ? message.method : undefined,
        ),
      ).toEqual(['server/discover', 'initialize']);
    } finally {
      vi.useRealTimers();
    }
  });
});
