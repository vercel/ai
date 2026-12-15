import type { HarnessV1StreamPart } from '@ai-sdk/harness';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPi } from './pi-harness';
import {
  close,
  createFakePi,
  listen,
  readBody,
  runPromptTurn,
  toolCallChunks,
  useScriptedPiModel,
  type ModelRequestBody,
} from './test-helpers';

const MCP_TOKEN = 'mcp-test-token';

type JsonRpcRequest = {
  readonly id?: number | string;
  readonly method: string;
  readonly params?: {
    readonly name?: string;
    readonly arguments?: Readonly<Record<string, string>>;
  };
};

type McpRequestRecord = {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
  readonly toolName: string | undefined;
  readonly literal: string | string[] | undefined;
};

type McpTool = {
  readonly description: string;
  readonly call: (args: Readonly<Record<string, string>>) => object;
};

const MCP_SERVERS: Readonly<Record<string, Readonly<Record<string, McpTool>>>> =
  {
    '/memory': {
      echo: {
        description: 'Echo the given text back.',
        call: args => ({ echoed: args.text }),
      },
    },
    '/brand_ai': {
      brand_check: {
        description: 'Check text against the brand guidelines.',
        call: () => ({ ok: true, issues: [] }),
      },
    },
  };

const createMcpServer = () => {
  const requests: McpRequestRecord[] = [];
  const sessionIds = new Map<string, string>();
  const deletedSessionIds: string[] = [];

  const respond = (
    response: ServerResponse,
    sessionId: string,
    id: JsonRpcRequest['id'],
    result: object,
  ) => {
    response
      .writeHead(200, {
        'content-type': 'application/json',
        'mcp-session-id': sessionId,
      })
      .end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  };

  const server = createServer(async (request, response) => {
    const requestPath = request.url ?? '';
    const body = await readBody(request);
    const message: JsonRpcRequest | undefined =
      request.method === 'POST' ? JSON.parse(body) : undefined;
    requests.push({
      method: message?.method ?? request.method ?? '',
      path: requestPath,
      authorization: request.headers.authorization,
      toolName: message?.params?.name,
      literal: request.headers['x-literal'],
    });

    const tools = MCP_SERVERS[requestPath];
    if (request.headers.authorization !== `Bearer ${MCP_TOKEN}`) {
      response.writeHead(401).end();
      return;
    }
    if (tools == null) {
      response.writeHead(404).end();
      return;
    }
    if (request.method === 'DELETE') {
      deletedSessionIds.push(String(request.headers['mcp-session-id']));
      response.writeHead(200).end();
      return;
    }
    if (message == null || message.id == null) {
      response.writeHead(202).end();
      return;
    }

    const sessionId = `${requestPath.slice(1)}-session`;
    if (message.method === 'initialize') {
      sessionIds.set(requestPath, sessionId);
      respond(response, sessionId, message.id, {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: requestPath.slice(1), version: '1.0.0' },
      });
      return;
    }
    if (message.method === 'tools/list') {
      respond(response, sessionId, message.id, {
        tools: Object.entries(tools).map(([name, tool]) => ({
          name,
          description: tool.description,
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' }, query: { type: 'string' } },
          },
        })),
      });
      return;
    }
    if (message.method === 'tools/call') {
      const tool = tools[message.params?.name ?? ''];
      const events = [
        {
          jsonrpc: '2.0',
          method: 'notifications/message',
          params: { level: 'info', data: 'tool called' },
        },
        {
          jsonrpc: '2.0',
          id: message.id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  tool?.call(message.params?.arguments ?? {}),
                ),
              },
            ],
          },
        },
      ];
      response
        .writeHead(200, {
          'content-type': 'text/event-stream',
          'mcp-session-id': sessionId,
        })
        .end(
          events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
        );
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32601, message: 'Method not found' },
      }),
    );
  });

  return { server, requests, sessionIds, deletedSessionIds };
};

const MODEL_SCRIPT: ReadonlyArray<ReadonlyArray<object>> = [
  toolCallChunks('tool_search', { query: 'brand check' }),
  toolCallChunks('mcp__brand_ai__brand_check', { query: 'hello' }),
];

const declaredToolNames = (body: ModelRequestBody | undefined): string[] =>
  (body?.tools ?? []).map(tool => tool.function.name);

describe("Pi's native MCP over streamable HTTP", () => {
  const mcp = createMcpServer();
  const scripted = useScriptedPiModel();
  const { model, agentDir } = scripted;
  model.enqueue(...MODEL_SCRIPT);
  let mcpUrl = '';

  beforeAll(async () => {
    mcpUrl = await listen(mcp.server);
  });

  afterAll(async () => {
    await close(mcp.server);
  });

  it('declares direct tools, loads deferred tools through tool_search and closes connections on destroy', async () => {
    const sessionWorkDir = '/sandbox/workspace';
    const sandboxSession = await createJustBashNetworkSandboxSession({
      cwd: sessionWorkDir,
    });
    const headers = { Authorization: `Bearer ${MCP_TOKEN}` };
    const harness = createFakePi(scripted.url, {
      mcpServers: {
        memory: { url: `${mcpUrl}/memory`, headers },
        brand_ai: { url: `${mcpUrl}/brand_ai`, headers, exposure: 'deferred' },
      },
    });

    const session = await harness.doStart({
      sessionId: 'session-native-mcp',
      sandboxSession,
      sessionWorkDir,
    });
    const parts: HarnessV1StreamPart[] = [];
    try {
      const control = await session.doPromptTurn({
        prompt: 'Run a brand check.',
        model: 'fake/fake-model',
        tools: [],
        skills: [],
        emit: part => {
          parts.push(part);
        },
      });
      await control.done;
    } finally {
      await session.doDestroy();
    }

    expect(declaredToolNames(model.requests[0])).toEqual(
      expect.arrayContaining(['mcp__memory__echo', 'tool_search']),
    );
    expect(declaredToolNames(model.requests[0])).not.toContain(
      'mcp__brand_ai__brand_check',
    );
    expect(declaredToolNames(model.requests[1])).toContain(
      'mcp__brand_ai__brand_check',
    );

    const toolCalls = parts.filter(part => part.type === 'tool-call');
    expect(toolCalls).toEqual([
      expect.objectContaining({
        toolName: 'tool_search',
        providerExecuted: true,
        dynamic: true,
      }),
      expect.objectContaining({
        toolName: 'mcp__brand_ai__brand_check',
        providerExecuted: true,
        dynamic: true,
      }),
    ]);
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-result',
        toolName: 'mcp__brand_ai__brand_check',
        result: { ok: true, issues: [] },
      }),
    );
    expect(parts.at(-1)?.type).toBe('finish');

    expect(mcp.requests.length).toBeGreaterThan(0);
    for (const request of mcp.requests) {
      expect(request.authorization).toBe(`Bearer ${MCP_TOKEN}`);
      expect(request.path).not.toMatch(/well-known|oauth/);
    }
    expect(mcp.requests).toContainEqual({
      method: 'tools/call',
      path: '/brand_ai',
      authorization: `Bearer ${MCP_TOKEN}`,
      toolName: 'brand_check',
      literal: undefined,
    });

    expect(mcp.deletedSessionIds.sort()).toEqual(
      [...mcp.sessionIds.values()].sort(),
    );
    expect(mcp.sessionIds.size).toBe(2);
    expect(
      readdirSync(agentDir).filter(name => name.startsWith('mcp')),
    ).toEqual([]);
  });
  it.each([
    '!printf command-ran',
    '$HARNESS_PI_TEST_SECRET',
    'tenant-${HARNESS_PI_TEST_SECRET}',
    '$!literal-$$HARNESS_PI_TEST_SECRET',
  ])(
    'sends MCP header %j literally through the native transport',
    async value => {
      vi.stubEnv('HARNESS_PI_TEST_SECRET', 'host-secret');
      const sandboxSession = await createJustBashNetworkSandboxSession({
        cwd: '/sandbox/workspace',
      });
      const firstRequest = mcp.requests.length;
      let session;
      try {
        session = await createFakePi(scripted.url, {
          mcpServers: {
            memory: {
              url: `${mcpUrl}/memory`,
              headers: {
                Authorization: `Bearer ${MCP_TOKEN}`,
                'x-literal': value,
              },
            },
          },
        }).doStart({
          sessionId: 'session-mcp-literal-header',
          sandboxSession,
          sessionWorkDir: '/sandbox/workspace',
        });
        await runPromptTurn(session, 'Hello.');
        const requests = mcp.requests.slice(firstRequest);
        expect(requests.length).toBeGreaterThan(0);
        for (const request of requests) {
          expect(request.literal).toBe(value);
        }
      } finally {
        await session?.doDestroy();
        await sandboxSession.destroy();
        vi.unstubAllEnvs();
      }
    },
  );

  it('fails session start when Pi rejects an MCP server entry', async () => {
    const sessionWorkDir = '/sandbox/workspace';
    const sandboxSession = await createJustBashNetworkSandboxSession({
      cwd: sessionWorkDir,
    });

    await expect(
      createFakePi(scripted.url, { mcpServers: { broken: {} } }).doStart({
        sessionId: 'session-invalid-mcp',
        sandboxSession,
        sessionWorkDir,
      }),
    ).rejects.toThrow('Invalid MCP server');
  });

  it('fails session start when an MCP server exposure is null', async () => {
    const sessionWorkDir = '/sandbox/workspace';
    const sandboxSession = await createJustBashNetworkSandboxSession({
      cwd: sessionWorkDir,
    });

    await expect(
      createPi({
        auth: {},
        mcpServers: {
          memory: { url: `${mcpUrl}/memory`, exposure: null },
        },
      }).doStart({
        sessionId: 'session-null-mcp-exposure',
        sandboxSession,
        sessionWorkDir,
      }),
    ).rejects.toThrow('exposure must be one of');
  });

  it("does not use Pi's stored OAuth credentials for a server without an Authorization header", async () => {
    const sessionWorkDir = '/sandbox/workspace';
    const sandboxSession = await createJustBashNetworkSandboxSession({
      cwd: sessionWorkDir,
    });
    const url = `${mcpUrl}/memory`;
    const authFile = path.join(agentDir, 'mcp-auth.json');
    const stored = JSON.stringify({
      [`mcp__memory|${url}`]: {
        serverUrl: url,
        tokens: { access_token: MCP_TOKEN, token_type: 'Bearer' },
        tokensExpireAt: Date.now() + 3_600_000,
      },
    });
    writeFileSync(authFile, stored);
    const firstRequest = mcp.requests.length;

    const session = await createFakePi(scripted.url, {
      mcpServers: { memory: { url } },
    }).doStart({
      sessionId: 'session-mcp-no-stored-credentials',
      sandboxSession,
      sessionWorkDir,
    });
    try {
      await runPromptTurn(session, 'Hello.');
    } finally {
      await session.doDestroy();
    }

    const requests = mcp.requests.slice(firstRequest);
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.map(request => request.authorization)).not.toContain(
      `Bearer ${MCP_TOKEN}`,
    );
    expect(readFileSync(authFile, 'utf8')).toBe(stored);
    rmSync(authFile);
  });
});
