import {
  createTestServer,
  TestResponseController,
} from '@ai-sdk/test-server/with-vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMCPClient } from './mcp-client';
import { HttpMCPTransport } from './mcp-http-transport';
import {
  LATEST_LEGACY_PROTOCOL_VERSION,
  LATEST_PROTOCOL_VERSION,
} from './types';
import { MCPClientError } from '../error/mcp-client-error';
import { UnauthorizedError, type OAuthClientProvider } from './oauth';
import type { OAuthTokens } from './oauth-types';

function createAbortableSseResponse({
  signal,
  onAbort,
}: {
  signal: AbortSignal;
  onAbort: () => void;
}): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        signal.addEventListener(
          'abort',
          () => {
            onAbort();
            controller.error(signal.reason);
          },
          { once: true },
        );
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

function createLegacyHttpTransport(
  options: ConstructorParameters<typeof HttpMCPTransport>[0],
): HttpMCPTransport {
  return new HttpMCPTransport({
    initialProtocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
    ...options,
  });
}

describe('HttpMCPTransport', () => {
  const server = createTestServer({
    'http://localhost:4000/mcp': {
      response: {
        type: 'json-value',
        body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
        headers: { 'mcp-session-id': 'abc123' },
      },
    },
    'http://localhost:4000/stream': {},
  });

  let transport: HttpMCPTransport;

  beforeEach(() => {
    vi.useFakeTimers();
    transport = createLegacyHttpTransport({
      url: 'http://localhost:4000/mcp',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should POST JSON and receive JSON response', async () => {
    await transport.start();

    const message = {
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 1,
      params: {},
    };

    const messagePromise = new Promise(resolve => {
      transport.onmessage = msg => resolve(msg);
    });

    await transport.send(message);

    const received = await messagePromise;
    expect(received).toEqual({ jsonrpc: '2.0', id: 1, result: { ok: true } });

    expect(server.calls[1].requestMethod).toBe('POST');
    expect(server.calls[1].requestHeaders).toEqual({
      'mcp-protocol-version': LATEST_LEGACY_PROTOCOL_VERSION,
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    });
  });

  it('should handle text/event-stream responses', async () => {
    transport = createLegacyHttpTransport({
      url: 'http://localhost:4000/stream',
    });
    const controller = new TestResponseController();

    // Avoid locking a single ReadableStream for both GET (start) and POST (send)
    // GET from start -> 405 (no inbound SSE)
    // POST send -> controlled stream with text/event-stream
    server.urls['http://localhost:4000/stream'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'controlled-stream',
            controller,
            headers: { 'content-type': 'text/event-stream' },
          };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();

    const msgPromise = new Promise(resolve => {
      transport.onmessage = msg => resolve(msg);
    });

    const message = {
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 2,
      params: {},
    };
    await transport.send(message);

    controller.write(
      `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 2, result: { ok: true } })}\n\n`,
    );

    expect(await msgPromise).toEqual({
      jsonrpc: '2.0',
      id: 2,
      result: { ok: true },
    });
  });

  it('should initialize MCP client from SSE response without explicit event field', async () => {
    const controller = new TestResponseController();

    server.urls['http://localhost:4000/stream'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'controlled-stream',
            controller,
            headers: { 'content-type': 'text/event-stream' },
          };
        case 2:
          return { type: 'empty', status: 202 };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    const clientPromise = createMCPClient({
      protocolVersionDiscovery: false,
      transport: {
        type: 'http',
        url: 'http://localhost:4000/stream',
      },
    });

    await vi.waitFor(() => {
      expect(server.calls[1]?.requestMethod).toBe('POST');
    });

    controller.write(
      `data: ${JSON.stringify({
        jsonrpc: '2.0',
        id: 0,
        result: {
          protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
          capabilities: {},
          serverInfo: { name: 'test-server', version: '1.0.0' },
        },
      })}\n\n`,
    );

    const client = await clientPromise;
    expect(client.serverInfo).toEqual({
      name: 'test-server',
      version: '1.0.0',
    });

    await client.close();
  });

  it.each(['ends cleanly', 'breaks off'])(
    'should reject a tool call when its SSE response %s before a JSON-RPC response',
    async mode => {
      let streamController:
        | ReadableStreamDefaultController<Uint8Array>
        | undefined;
      const fetch = vi.fn(
        async (_input: RequestInfo | URL, init?: RequestInit) => {
          if (init?.method !== 'POST') {
            return new Response(null, { status: 405 });
          }

          const message = JSON.parse(String(init.body));
          if (message.method === 'initialize') {
            return Response.json({
              jsonrpc: '2.0',
              id: message.id,
              result: {
                protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
                capabilities: { tools: {} },
                serverInfo: { name: 'test-server', version: '1.0.0' },
              },
            });
          }

          if (message.method === 'notifications/initialized') {
            return new Response(null, { status: 202 });
          }

          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                streamController = controller;
                controller.enqueue(
                  new TextEncoder().encode(': keep-alive\n\n'),
                );
              },
            }),
            { headers: { 'content-type': 'text/event-stream' } },
          );
        },
      );
      const client = await createMCPClient({
        protocolVersionDiscovery: false,
        transport: { type: 'http', url: 'http://localhost:4000/mcp', fetch },
        onUncaughtError: vi.fn(),
      });
      const onResolved = vi.fn();
      const onRejected = vi.fn();

      try {
        void client
          .callTool({ name: 'echo', arguments: {} })
          .then(onResolved, onRejected);

        await vi.waitFor(() => {
          expect(streamController).toBeDefined();
        });

        if (mode === 'ends cleanly') {
          streamController!.close();
        } else {
          streamController!.error(new TypeError('terminated'));
        }

        await vi.waitFor(() => {
          expect(onRejected).toHaveBeenCalledWith(expect.any(MCPClientError));
        });
        expect(onResolved).not.toHaveBeenCalled();
      } finally {
        await client.close();
      }
    },
  );

  it('should abort an unterminated initialization response on timeout', async () => {
    let responseAborted = false;
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== 'POST') {
          return new Response(null, { status: 405 });
        }

        return createAbortableSseResponse({
          signal: init.signal as AbortSignal,
          onAbort: () => {
            responseAborted = true;
          },
        });
      },
    );
    const clientPromise = createMCPClient({
      protocolVersionDiscovery: false,
      transport: {
        type: 'http',
        url: 'http://localhost:4000/mcp',
        fetch,
      },
      initializationOptions: { timeout: 100 },
    });
    const rejection = expect(clientPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'MCP client initialization timed out after 100ms',
    );

    await vi.advanceTimersByTimeAsync(100);

    await rejection;
    expect(responseAborted).toBe(true);
  });

  it('should wait for a slow protocol discovery response instead of falling back to initialize', async () => {
    const methods: string[] = [];
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== 'POST') {
          return new Response(null, { status: 405 });
        }

        const message = JSON.parse(String(init.body));
        methods.push(message.method);
        if (message.method !== 'server/discover') {
          return Response.json({
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: -32022,
              message: `Unsupported protocol version: ${LATEST_LEGACY_PROTOCOL_VERSION}`,
            },
          });
        }

        await new Promise(resolve => setTimeout(resolve, 2000));
        return Response.json({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            resultType: 'complete',
            supportedVersions: [LATEST_PROTOCOL_VERSION],
            capabilities: { tools: {} },
          },
        });
      },
    );

    const [client] = await Promise.all([
      createMCPClient({
        transport: { type: 'http', url: 'http://localhost:4000/mcp', fetch },
      }),
      vi.advanceTimersByTimeAsync(2000),
    ]);

    expect(methods).toEqual(['server/discover']);
    await client.close();
  });

  it('should explain legacy discovery incompatibility from an HTTP 400 without falling back', async () => {
    const methods: string[] = [];
    const data = {
      requested: LATEST_PROTOCOL_VERSION,
      supported: ['2025-06-18'],
    };
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const message = JSON.parse(String(init?.body));
        methods.push(message.method);
        return Response.json(
          {
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: -32022,
              message: 'Unsupported protocol version',
              data,
            },
          },
          { status: 400 },
        );
      },
    );

    await expect(
      createMCPClient({
        transport: { type: 'http', url: 'http://localhost:4000/mcp', fetch },
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('protocolVersionDiscovery: false'),
      code: -32022,
      data,
      statusCode: 400,
      url: 'http://localhost:4000/mcp',
      cause: expect.any(MCPClientError),
    });
    expect(methods).toEqual(['server/discover']);
  });

  it('should reject with a network error from protocol discovery without falling back to initialize', async () => {
    const methods: string[] = [];
    const networkError = new TypeError('fetch failed');
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== 'POST') {
          return new Response(null, { status: 405 });
        }

        methods.push(JSON.parse(String(init.body)).method);
        throw networkError;
      },
    );

    await expect(
      createMCPClient({
        transport: { type: 'http', url: 'http://localhost:4000/mcp', fetch },
      }),
    ).rejects.toBe(networkError);
    expect(methods).toEqual(['server/discover']);
  });

  it('should bound session cleanup after failed initialization', async () => {
    let resolveDeleteStarted: () => void;
    const deleteStarted = new Promise<void>(resolve => {
      resolveDeleteStarted = resolve;
    });
    let deleteAborted = false;
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'GET') {
          return new Response(null, { status: 405 });
        }

        if (init?.method === 'DELETE') {
          resolveDeleteStarted();
          return new Promise<Response>((_, reject) => {
            const signal = init.signal as AbortSignal;
            signal.addEventListener(
              'abort',
              () => {
                deleteAborted = true;
                reject(signal.reason);
              },
              { once: true },
            );
          });
        }

        const message = JSON.parse(String(init?.body));
        if (message.method === 'initialize') {
          return Response.json(
            {
              jsonrpc: '2.0',
              id: message.id,
              result: {
                protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
                capabilities: {},
                serverInfo: { name: 'test-server', version: '1.0.0' },
              },
            },
            { headers: { 'mcp-session-id': 'cleanup-session' } },
          );
        }

        return new Response('failed initialized notification', {
          status: 500,
        });
      },
    );
    const clientPromise = createMCPClient({
      protocolVersionDiscovery: false,
      transport: {
        type: 'http',
        url: 'http://localhost:4000/mcp',
        fetch,
      },
      initializationOptions: { timeout: 100 },
    });
    const rejection = expect(clientPromise).rejects.toSatisfy(
      error =>
        MCPClientError.isInstance(error) &&
        error.message === 'MCP client initialization timed out after 100ms',
    );

    await deleteStarted;
    await vi.advanceTimersByTimeAsync(100);

    await rejection;
    expect(deleteAborted).toBe(true);
  });

  it.each([
    ['timeout', { timeout: 100 }],
    ['maximum total timeout', { maxTotalTimeout: 100 }],
  ])(
    'should abort an unterminated request response at its %s',
    async (_, options) => {
      let responseAborted = false;
      const fetch = vi.fn(
        async (_input: RequestInfo | URL, init?: RequestInit) => {
          if (init?.method !== 'POST') {
            return new Response(null, { status: 405 });
          }

          const message = JSON.parse(String(init.body));
          if (message.method === 'initialize') {
            return Response.json({
              jsonrpc: '2.0',
              id: message.id,
              result: {
                protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
                capabilities: { tools: {} },
                serverInfo: { name: 'test-server', version: '1.0.0' },
              },
            });
          }

          if (message.method === 'notifications/initialized') {
            return new Response(null, { status: 202 });
          }

          return createAbortableSseResponse({
            signal: init.signal as AbortSignal,
            onAbort: () => {
              responseAborted = true;
            },
          });
        },
      );
      const client = await createMCPClient({
        protocolVersionDiscovery: false,
        transport: {
          type: 'http',
          url: 'http://localhost:4000/mcp',
          fetch,
        },
      });
      const requestPromise = client.listTools({ options });
      const rejection = expect(requestPromise).rejects.toSatisfy(
        error =>
          MCPClientError.isInstance(error) &&
          error.message === 'Request timed out after 100ms',
      );

      await vi.advanceTimersByTimeAsync(100);

      await rejection;
      expect(responseAborted).toBe(true);
      await client.close();
    },
  );

  it('should (re)open inbound SSE after 202 Accepted', async () => {
    const controller = new TestResponseController();

    // Call 0 (GET from start): 405 -> no inbound SSE
    // Call 1 (POST send): 202 -> should trigger inbound SSE open
    // Call 2 (GET after 202): controlled stream opens successfully
    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return { type: 'empty', status: 202 };
        case 2:
          return { type: 'controlled-stream', controller };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();

    // POST a request that gets 202
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 1,
      params: {},
    });

    // openInboundSse() is fire-and-forget, so wait for the GET request to appear
    await vi.waitFor(() => {
      expect(server.calls[2]).toBeDefined();
    });

    expect(server.calls[2].requestMethod).toBe('GET');
    expect(server.calls[2].requestHeaders.accept).toBe('text/event-stream');
  });

  it('should DELETE to terminate session on close when session exists', async () => {
    // Call 0: GET from start returns 405 (skip SSE)
    // Call 1: POST returns JSON and sets mcp-session-id header
    // Call 2: DELETE on close to terminate session
    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'json-value',
            headers: { 'mcp-session-id': 'xyz-session' },
            body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
          };
        case 2:
          return { type: 'empty', status: 200 };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 1,
      params: {},
    });

    await transport.close();

    expect(server.calls[2].requestMethod).toBe('DELETE');
    expect(server.calls[2].requestHeaders['mcp-session-id']).toBe(
      'xyz-session',
    );
  });

  it('should not DELETE to terminate session on close when disabled', async () => {
    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      terminateSessionOnClose: false,
    });

    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'json-value',
            headers: { 'mcp-session-id': 'xyz-session' },
            body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
          };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 1,
      params: {},
    });

    await transport.close();

    expect(server.calls).toHaveLength(2);
    expect(server.calls[0].requestMethod).toBe('GET');
    expect(server.calls[1].requestMethod).toBe('POST');
  });

  it('should send initial session id on resumed HTTP requests', async () => {
    const initialSessionId = 'saved-session';
    const initialProtocolVersion = '2025-06-18';

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialSessionId,
      initialProtocolVersion,
    });

    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'json-value',
            body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
          };
        case 2:
          return {
            type: 'json-value',
            body: { jsonrpc: '2.0', id: 2, result: { ok: true } },
          };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 1,
      params: {},
    });
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'tools/list',
      id: 2,
      params: {},
    });

    expect(server.calls[0].requestMethod).toBe('GET');
    expect(server.calls[0].requestHeaders['mcp-session-id']).toBe(
      initialSessionId,
    );
    expect(server.calls[0].requestHeaders['mcp-protocol-version']).toBe(
      initialProtocolVersion,
    );

    expect(server.calls[1].requestMethod).toBe('POST');
    expect(server.calls[1].requestHeaders['mcp-session-id']).toBeUndefined();
    expect(server.calls[1].requestHeaders['mcp-protocol-version']).toBe(
      initialProtocolVersion,
    );

    expect(server.calls[2].requestMethod).toBe('POST');
    expect(server.calls[2].requestHeaders['mcp-session-id']).toBe(
      initialSessionId,
    );
    expect(server.calls[2].requestHeaders['mcp-protocol-version']).toBe(
      initialProtocolVersion,
    );
  });

  it('should notify when the server changes the session id', async () => {
    const onSessionIdChange = vi.fn();

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      onSessionIdChange,
    });

    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        default:
          return {
            type: 'json-value',
            headers: { 'mcp-session-id': 'new-session' },
            body: {
              jsonrpc: '2.0',
              id: callNumber,
              result: { ok: true },
            },
          };
      }
    };

    await transport.start();
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'initialize',
      id: 1,
      params: {},
    });
    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'tools/list',
      id: 2,
      params: {},
    });

    expect(onSessionIdChange).toHaveBeenCalledTimes(1);
    expect(onSessionIdChange).toHaveBeenCalledWith('new-session');
    expect(server.calls[2].requestHeaders['mcp-session-id']).toBe(
      'new-session',
    );
  });

  it('should notify and clear the session id when POST returns 404', async () => {
    const onSessionIdChange = vi.fn();
    const onSessionExpired = vi.fn();

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialSessionId: 'expired-session',
      onSessionIdChange,
      onSessionExpired,
    });

    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return { type: 'error', status: 404, body: 'Not Found' };
        case 2:
          return {
            type: 'json-value',
            body: { jsonrpc: '2.0', id: 2, result: { ok: true } },
          };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();
    await expect(
      transport.send({
        jsonrpc: '2.0' as const,
        method: 'tools/list',
        id: 1,
        params: {},
      }),
    ).rejects.toThrow('The MCP session expired');

    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(onSessionExpired).toHaveBeenCalledWith('expired-session');
    expect(onSessionIdChange).toHaveBeenCalledTimes(1);
    expect(onSessionIdChange).toHaveBeenCalledWith(undefined);

    await transport.send({
      jsonrpc: '2.0' as const,
      method: 'tools/list',
      id: 2,
      params: {},
    });

    expect(server.calls[2].requestHeaders['mcp-session-id']).toBeUndefined();
  });

  it('should notify and clear the session id when inbound SSE returns 404', async () => {
    const onSessionIdChange = vi.fn();
    const onSessionExpired = vi.fn();

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialSessionId: 'expired-session',
      onSessionIdChange,
      onSessionExpired,
    });

    server.urls['http://localhost:4000/mcp'].response = {
      type: 'error',
      status: 404,
      body: 'Not Found',
    };

    await transport.start();

    await vi.waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledWith('expired-session');
    });

    expect(server.calls[0].requestMethod).toBe('GET');
    expect(server.calls[0].requestHeaders['mcp-session-id']).toBe(
      'expired-session',
    );
    expect(onSessionIdChange).toHaveBeenCalledWith(undefined);
  });

  it('should report HTTP errors from POST', async () => {
    transport = new HttpMCPTransport({ url: 'http://localhost:4000/mcp' });

    const controller = new TestResponseController();
    server.urls['http://localhost:4000/mcp'].response = {
      type: 'controlled-stream',
      controller,
      headers: { 'content-type': 'text/event-stream' },
    };

    await transport.start();

    while (
      !(server.calls.length > 0 && server.calls[0].requestMethod === 'GET')
    ) {
      await vi.advanceTimersByTimeAsync(0);
    }

    // Now make POST fail
    server.urls['http://localhost:4000/mcp'].response = {
      type: 'error',
      status: 500,
      body: 'Internal Server Error',
    };

    const errorPromise = new Promise(resolve => {
      transport.onerror = e => resolve(e);
    });

    await expect(
      transport.send({
        jsonrpc: '2.0' as const,
        method: 'test',
        id: 3,
        params: {},
      }),
    ).rejects.toThrow('POSTing to endpoint');

    const error = await errorPromise;
    expect(error).toBeInstanceOf(MCPClientError);
    expect((error as Error).message).toContain('POSTing to endpoint');
    expect((error as MCPClientError).statusCode).toBe(500);
    expect((error as MCPClientError).url).toBe('http://localhost:4000/mcp');
    expect((error as MCPClientError).responseBody).toBe(
      'Internal Server Error',
    );
  });

  it('should expose HTTP status and JSON-RPC error details on a JSON-RPC error from POST', async () => {
    const body = {
      jsonrpc: '2.0',
      id: 1,
      error: {
        code: -32000,
        message: 'Unauthorized: token expired',
        data: { reason: 'expired' },
      },
    };
    server.urls['http://localhost:4000/mcp'].response = {
      type: 'error',
      status: 401,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    };

    transport = new HttpMCPTransport({ url: 'http://localhost:4000/mcp' });
    await transport.start();

    const onmessage = vi.fn();
    const onerror = vi.fn();
    transport.onmessage = onmessage;
    transport.onerror = onerror;

    const error = await transport
      .send({ jsonrpc: '2.0', method: 'tools/list', id: 1, params: {} })
      .catch(error => error);

    expect(MCPClientError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      message: 'Unauthorized: token expired',
      code: -32000,
      data: { reason: 'expired' },
      statusCode: 401,
      url: 'http://localhost:4000/mcp',
      responseBody: JSON.stringify(body),
      cause: body.error,
    });
    expect(onmessage).not.toHaveBeenCalled();
    // the caller handles the rejection, so it is not reported as uncaught
    // (the inbound SSE GET to the same URL may report its own 401)
    expect(onerror).not.toHaveBeenCalledWith(error);
  });

  it('should expose HTTP status, URL, and response body on 404 from POST', async () => {
    transport = new HttpMCPTransport({ url: 'http://localhost:4000/mcp' });

    server.urls['http://localhost:4000/mcp'].response = {
      type: 'error',
      status: 404,
      body: 'Not Found',
    };

    await transport.start();

    let captured: unknown;
    transport.onerror = e => {
      captured = e;
    };

    await expect(
      transport.send({
        jsonrpc: '2.0' as const,
        method: 'initialize',
        id: 1,
        params: {},
      }),
    ).rejects.toThrow('POSTing to endpoint');

    expect(captured).toBeInstanceOf(MCPClientError);
    const error = captured as MCPClientError;
    expect(error.statusCode).toBe(404);
    expect(error.url).toBe('http://localhost:4000/mcp');
    expect(error.responseBody).toBe('Not Found');
    expect(error.message).toContain('does not support HTTP transport');
  });

  it('should expose HTTP status and URL on GET SSE failure', async () => {
    transport = new HttpMCPTransport({ url: 'http://localhost:4000/mcp' });

    server.urls['http://localhost:4000/mcp'].response = {
      type: 'error',
      status: 503,
      body: 'Service Unavailable',
    };

    let captured: unknown;
    transport.onerror = e => {
      captured = e;
    };

    await transport.start();

    while (
      !(server.calls.length > 0 && server.calls[0].requestMethod === 'GET')
    ) {
      await vi.advanceTimersByTimeAsync(0);
    }

    // Wait for the GET error handler to run
    await vi.advanceTimersByTimeAsync(0);

    expect(captured).toBeInstanceOf(MCPClientError);
    const error = captured as MCPClientError;
    expect(error.statusCode).toBe(503);
    expect(error.url).toBe('http://localhost:4000/mcp');
    expect(error.message).toContain('GET SSE failed');
  });

  it('should handle inbound SSE messages without explicit event field', async () => {
    const controller = new TestResponseController();
    server.urls['http://localhost:4000/mcp'].response = {
      type: 'controlled-stream',
      controller,
      headers: { 'content-type': 'text/event-stream' },
    };

    const message = { jsonrpc: '2.0' as const, id: 1, result: { ok: true } };
    const messagePromise = new Promise(resolve => {
      transport.onmessage = msg => resolve(msg);
    });

    await transport.start();
    await vi.waitFor(() => {
      expect(server.calls[0]?.requestMethod).toBe('GET');
    });

    controller.write(`data: ${JSON.stringify(message)}\n\n`);

    expect(await messagePromise).toEqual(message);
  });

  it('should handle invalid JSON-RPC messages from inbound SSE', async () => {
    const controller = new TestResponseController();
    server.urls['http://localhost:4000/mcp'].response = {
      type: 'controlled-stream',
      controller,
      headers: { 'content-type': 'text/event-stream' },
    };

    const errorPromise = new Promise(resolve => {
      transport.onerror = e => resolve(e);
    });

    await transport.start();

    controller.write(
      `event: message\ndata: ${JSON.stringify({ foo: 'bar' })}\n\n`,
    );

    const error = await errorPromise;
    expect(error).toBeInstanceOf(MCPClientError);
    expect((error as Error).message).toContain('Failed to parse message');
  });

  it('should handle rejected inbound SSE cancel after stream errors', async () => {
    const streamError = new TypeError('terminated');
    let streamController:
      | ReadableStreamDefaultController<Uint8Array>
      | undefined;

    const fetch = vi.fn(async () => {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
          },
        }),
        {
          headers: { 'content-type': 'text/event-stream' },
        },
      );
    });

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      fetch,
    });

    const errors: unknown[] = [];
    transport.onerror = error => {
      errors.push(error);
    };

    await transport.start();

    await vi.waitFor(() => {
      expect(streamController).toBeDefined();
    });

    streamController!.error(streamError);

    await vi.waitFor(() => {
      expect(errors).toContain(streamError);
    });

    await transport.close();

    await vi.waitFor(() => {
      expect(errors.filter(error => error === streamError)).toHaveLength(2);
    });
  });

  it('should handle non-JSON-RPC response for notifications', async () => {
    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'json-value',
            body: { ok: true },
          };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();

    // Send a notification (no 'id' field)
    const notification = {
      jsonrpc: '2.0' as const,
      method: 'notifications/initialized',
    };

    // Should not throw even though server returned non-JSON-RPC response
    await expect(transport.send(notification)).resolves.toBeUndefined();
  });

  it('should send custom headers with all requests', async () => {
    const customHeaders = {
      authorization: 'Bearer test-token',
      'x-custom-header': 'test-value',
    } as const;

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      headers: customHeaders,
    });

    // Avoid reusing the same stream across GET (start) and POST (send)
    // GET from start -> 405 (no inbound SSE)
    // POST send -> JSON OK
    server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
      switch (callNumber) {
        case 0:
          return { type: 'error', status: 405 };
        case 1:
          return {
            type: 'json-value',
            body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
            headers: { 'content-type': 'application/json' },
          };
        default:
          return { type: 'empty', status: 200 };
      }
    };

    await transport.start();

    const message = {
      jsonrpc: '2.0' as const,
      method: 'test',
      params: { foo: 'bar' },
      id: '1',
    };

    await transport.send(message);

    expect(server.calls[0].requestHeaders).toEqual({
      'mcp-protocol-version': LATEST_LEGACY_PROTOCOL_VERSION,
      accept: 'text/event-stream',
      ...customHeaders,
    });
    expect(server.calls[0].requestUserAgent).toContain('ai-sdk/');

    expect(server.calls[1].requestHeaders).toEqual({
      'content-type': 'application/json',
      'mcp-protocol-version': LATEST_LEGACY_PROTOCOL_VERSION,
      accept: 'application/json, text/event-stream',
      ...customHeaders,
    });
    expect(server.calls[1].requestUserAgent).toContain('ai-sdk/');
  });

  it('should send Mcp-Name on events requests that carry a name', async () => {
    const mcpNames: Record<string, string | null> = {};
    const fetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const message = JSON.parse(String(init?.body));
        mcpNames[message.method] = new Headers(init?.headers).get('mcp-name');
        return Response.json({ jsonrpc: '2.0', id: message.id, result: {} });
      },
    );
    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialProtocolVersion: LATEST_PROTOCOL_VERSION,
      fetch,
    });
    await transport.start();

    for (const [id, method] of [
      'events/list',
      'events/subscribe',
      'events/unsubscribe',
    ].entries()) {
      await transport.send({
        jsonrpc: '2.0',
        id,
        method,
        params: method === 'events/list' ? {} : { name: 'incident.created' },
      });
    }

    expect(mcpNames).toEqual({
      'events/list': null,
      'events/subscribe': 'incident.created',
      'events/unsubscribe': 'incident.created',
    });
  });

  it('should deduplicate OAuth refresh when inbound SSE and initialize both get 401', async () => {
    const trace: string[] = [];
    let storedTokens: OAuthTokens = {
      access_token: 'expired-access-token',
      token_type: 'Bearer',
      refresh_token: 'rotating-refresh-token',
      authorization_server: 'http://localhost:4000/',
      token_endpoint: 'http://localhost:4000/token',
    };
    let releaseRefresh: () => void;
    const refreshGate = new Promise<void>(resolve => {
      releaseRefresh = resolve;
    });
    const refreshRequests: URLSearchParams[] = [];

    const authProvider: OAuthClientProvider = {
      tokens: vi.fn(async () => storedTokens),
      saveTokens: vi.fn(async tokens => {
        storedTokens = tokens;
      }),
      redirectToAuthorization: vi.fn(),
      saveCodeVerifier: vi.fn(),
      codeVerifier: vi.fn(async () => 'verifier'),
      redirectUrl: 'http://localhost:4000/callback',
      clientMetadata: {
        redirect_uris: ['http://localhost:4000/callback'],
      },
      clientInformation: vi.fn(async () => ({ client_id: 'test-client' })),
    };

    const fetchFn = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const headers = new Headers(init?.headers);
        trace.push(`${method} ${url.pathname}`);

        if (url.href === 'http://localhost:4000/mcp') {
          if (headers.get('authorization') === 'Bearer expired-access-token') {
            trace.push(`${method} ${url.pathname} 401`);
            return new Response(null, {
              status: 401,
              headers: {
                'www-authenticate':
                  'Bearer resource_metadata="http://localhost:4000/.well-known/oauth-protected-resource"',
              },
            });
          }

          if (method === 'GET') {
            return new Response(null, { status: 405 });
          }

          if (
            typeof init?.body === 'string' &&
            init.body.includes('notifications/initialized')
          ) {
            return new Response(null, { status: 202 });
          }

          return Response.json({
            jsonrpc: '2.0',
            id: 0,
            result: {
              protocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
              capabilities: {},
              serverInfo: { name: 'test-server', version: '1.0.0' },
            },
          });
        }

        if (
          url.href ===
          'http://localhost:4000/.well-known/oauth-protected-resource'
        ) {
          return Response.json({
            resource: 'http://localhost:4000',
            authorization_servers: ['http://localhost:4000'],
          });
        }

        if (
          url.href ===
          'http://localhost:4000/.well-known/oauth-authorization-server'
        ) {
          return Response.json({
            issuer: 'http://localhost:4000',
            authorization_endpoint: 'http://localhost:4000/authorize',
            token_endpoint: 'http://localhost:4000/token',
            response_types_supported: ['code'],
            code_challenge_methods_supported: ['S256'],
            grant_types_supported: ['refresh_token'],
            token_endpoint_auth_methods_supported: ['none'],
          });
        }

        if (url.href === 'http://localhost:4000/token') {
          refreshRequests.push(init?.body as URLSearchParams);
          await refreshGate;

          return Response.json({
            access_token: `refreshed-access-token-${refreshRequests.length}`,
            token_type: 'Bearer',
            refresh_token: `rotating-refresh-token-${refreshRequests.length}`,
          });
        }

        return new Response(null, { status: 404 });
      },
    );

    const clientPromise = createMCPClient({
      protocolVersionDiscovery: false,
      transport: {
        type: 'http',
        url: 'http://localhost:4000/mcp',
        authProvider,
        fetch: fetchFn,
      },
    });

    await vi.waitFor(() => {
      expect(trace).toContain('GET /mcp 401');
      expect(trace).toContain('POST /mcp 401');
    });

    expect(refreshRequests).toHaveLength(1);

    releaseRefresh!();
    const client = await clientPromise;
    await client.close();

    expect(refreshRequests).toHaveLength(1);
  });

  it('should use the scope from an OAuth challenge for authorization', async () => {
    let authorizationUrl: URL | undefined;
    const authProvider: OAuthClientProvider = {
      tokens: vi.fn(async () => undefined),
      saveTokens: vi.fn(),
      redirectToAuthorization: vi.fn(async url => {
        authorizationUrl = url;
      }),
      saveCodeVerifier: vi.fn(),
      codeVerifier: vi.fn(async () => 'verifier'),
      redirectUrl: 'http://localhost:4000/callback',
      clientMetadata: {
        redirect_uris: ['http://localhost:4000/callback'],
      },
      clientInformation: vi.fn(async () => ({ client_id: 'test-client' })),
      saveAuthorizationServerInformation: vi.fn(),
    };

    const fetchFn = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));

        if (url.href === 'http://localhost:4000/mcp') {
          return new Response(null, {
            status: init?.method === 'POST' ? 401 : 405,
            headers:
              init?.method === 'POST'
                ? {
                    'www-authenticate':
                      'Bearer resource_metadata="http://localhost:4000/.well-known/oauth-protected-resource", scope="mcp.challenge"',
                  }
                : undefined,
          });
        }

        if (
          url.href ===
          'http://localhost:4000/.well-known/oauth-protected-resource'
        ) {
          return Response.json({
            resource: 'http://localhost:4000/mcp',
            authorization_servers: ['http://localhost:4000'],
            scopes_supported: ['mcp.read', 'mcp.write'],
          });
        }

        if (
          url.href ===
          'http://localhost:4000/.well-known/oauth-authorization-server'
        ) {
          return Response.json({
            issuer: 'http://localhost:4000',
            authorization_endpoint: 'http://localhost:4000/authorize',
            token_endpoint: 'http://localhost:4000/token',
            response_types_supported: ['code'],
            code_challenge_methods_supported: ['S256'],
          });
        }

        throw new Error(`Unexpected request: ${url.href}`);
      },
    );

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      authProvider,
      fetch: fetchFn,
    });

    await transport.start();

    await expect(
      transport.send({
        jsonrpc: '2.0',
        method: 'initialize',
        id: 1,
        params: {},
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    expect(authorizationUrl?.searchParams.get('scope')).toBe('mcp.challenge');
    await transport.close();
  });

  describe('redirect option', () => {
    it('should pass redirect: error to POST fetch on send()', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      transport = new HttpMCPTransport({
        url: 'http://localhost:4000/mcp',
        redirect: 'error',
      });

      server.urls['http://localhost:4000/mcp'].response = ({ callNumber }) => {
        switch (callNumber) {
          case 0:
            return { type: 'error', status: 405 };
          case 1:
            return {
              type: 'json-value',
              body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
            };
          default:
            return { type: 'empty', status: 200 };
        }
      };

      await transport.start();
      fetchSpy.mockClear();

      await transport.send({
        jsonrpc: '2.0' as const,
        method: 'initialize',
        id: 1,
        params: {},
      });

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ redirect: 'error' }),
      );

      fetchSpy.mockRestore();
    });

    it('should pass redirect: error to GET fetch on start()', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      transport = new HttpMCPTransport({
        url: 'http://localhost:4000/mcp',
        redirect: 'error',
      });

      server.urls['http://localhost:4000/mcp'].response = {
        type: 'error',
        status: 405,
      };

      await transport.start();

      await vi.waitFor(() => {
        expect(fetchSpy).toHaveBeenCalled();
      });

      expect(fetchSpy).toHaveBeenCalledWith(
        'http://localhost:4000/mcp',
        expect.objectContaining({ redirect: 'error', method: 'GET' }),
      );

      fetchSpy.mockRestore();
    });

    it('should default redirect to error', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      transport = new HttpMCPTransport({
        url: 'http://localhost:4000/mcp',
      });

      server.urls['http://localhost:4000/mcp'].response = {
        type: 'error',
        status: 405,
      };

      await transport.start();

      await vi.waitFor(() => {
        expect(fetchSpy).toHaveBeenCalled();
      });

      expect(fetchSpy).toHaveBeenCalledWith(
        'http://localhost:4000/mcp',
        expect.objectContaining({ redirect: 'error', method: 'GET' }),
      );

      fetchSpy.mockRestore();
    });
  });

  describe('custom fetch', () => {
    it('should use provided fetch function instead of globalThis.fetch', async () => {
      const customFetch = vi.fn(globalThis.fetch);

      transport = new HttpMCPTransport({
        url: 'http://localhost:4000/mcp',
        fetch: customFetch,
      });

      server.urls['http://localhost:4000/mcp'].response = {
        type: 'error',
        status: 405,
      };

      await transport.start();

      await vi.waitFor(() => {
        expect(customFetch).toHaveBeenCalled();
      });

      expect(customFetch).toHaveBeenCalledWith(
        'http://localhost:4000/mcp',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('should use provided fetch function for POST send()', async () => {
      const customFetch = vi.fn(globalThis.fetch);

      transport = new HttpMCPTransport({
        url: 'http://localhost:4000/mcp',
        fetch: customFetch,
      });

      server.urls['http://localhost:4000/mcp'].response = {
        type: 'json-value',
        body: { jsonrpc: '2.0', id: 1, result: { ok: true } },
        headers: { 'mcp-session-id': 'abc123' },
      };

      await transport.start();

      const message = {
        jsonrpc: '2.0' as const,
        method: 'initialize',
        id: 1,
        params: {},
      };

      await transport.send(message);

      expect(customFetch).toHaveBeenCalledWith(
        'http://localhost:4000/mcp',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('protocol version downgrade', () => {
    it('should use LATEST_LEGACY_PROTOCOL_VERSION by default', async () => {
      await transport.start();

      const message = {
        jsonrpc: '2.0' as const,
        method: 'initialize',
        id: 1,
        params: {},
      };

      await transport.send(message);

      expect(server.calls[1].requestHeaders['mcp-protocol-version']).toBe(
        LATEST_LEGACY_PROTOCOL_VERSION,
      );
    });

    it('should use negotiated protocolVersion in headers after it is set', async () => {
      const negotiatedVersion = '2025-06-18';

      server.urls['http://localhost:4000/mcp'].response = {
        type: 'json-value',
        body: { jsonrpc: '2.0', id: 2, result: { ok: true } },
        headers: { 'mcp-session-id': 'abc123' },
      };

      await transport.start();

      // Simulate the client setting the negotiated version after initialize
      transport.protocolVersion = negotiatedVersion;

      const message = {
        jsonrpc: '2.0' as const,
        method: 'tools/list',
        id: 2,
        params: {},
      };

      const messagePromise = new Promise(resolve => {
        transport.onmessage = msg => resolve(msg);
      });

      await transport.send(message);

      await messagePromise;

      // The POST for tools/list should use the negotiated version
      const postCall = server.calls.find(
        c =>
          c.requestMethod === 'POST' &&
          c.requestBodyJson.then(body => body.method === 'tools/list'),
      );
      expect(postCall?.requestHeaders['mcp-protocol-version']).toBe(
        negotiatedVersion,
      );
    });
  });

  it('should cancel an open SSE response stream reader when options.signal aborts', async () => {
    vi.useRealTimers();
    let streamCancelled = false;
    const onMessage = vi.fn();
    const onError = vi.fn();

    const customFetch = vi.fn(async () => {
      return new Response(
        new ReadableStream<Uint8Array>({
          start() {
            // Keep the SSE stream open without reacting to fetch signal
          },
          cancel() {
            streamCancelled = true;
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    });

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialProtocolVersion: LATEST_PROTOCOL_VERSION,
      fetch: customFetch,
    });
    transport.onmessage = onMessage;
    transport.onerror = onError;
    await transport.start();

    const abortController = new AbortController();
    await transport.send(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'slow-tool', arguments: {} },
      },
      { signal: abortController.signal },
    );

    abortController.abort(new Error('cancel sse'));

    await vi.waitFor(() => {
      expect(streamCancelled).toBe(true);
    });
    expect(onMessage).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('should drop JSON responses resolved after options.signal aborts and expose dropsAbortedResponses', async () => {
    vi.useRealTimers();
    const onMessage = vi.fn();
    let resolveText!: (value: string) => void;

    const customFetch = vi.fn(async () => {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: () =>
          new Promise<string>(resolve => {
            resolveText = resolve;
          }),
      } as Response;
    });

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialProtocolVersion: LATEST_PROTOCOL_VERSION,
      fetch: customFetch,
    });
    transport.onmessage = onMessage;
    await transport.start();

    expect(transport.dropsAbortedResponses).toBe(true);

    const abortController = new AbortController();
    const sendPromise = transport.send(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'slow-tool', arguments: {} },
      },
      { signal: abortController.signal },
    );

    await vi.waitFor(() => {
      expect(resolveText).toBeDefined();
    });

    abortController.abort(new Error('cancel json'));
    resolveText(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: { resultType: 'complete', content: [] },
      }),
    );

    await sendPromise;
    expect(onMessage).not.toHaveBeenCalled();

    const legacyTransport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialProtocolVersion: LATEST_LEGACY_PROTOCOL_VERSION,
      fetch: customFetch,
    });
    expect(legacyTransport.dropsAbortedResponses).toBe(false);
  });

  it('should ignore SSE keep-alive comment lines on long-lived streams and deliver notifications cleanly', async () => {
    vi.useRealTimers();
    const receivedMessages: unknown[] = [];
    const onError = vi.fn();
    const encoder = new TextEncoder();

    const customFetch = vi.fn(async () => {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(':\r\n'));
            controller.enqueue(
              encoder.encode(
                `event: message\ndata: ${JSON.stringify({
                  jsonrpc: '2.0',
                  method: 'notifications/subscriptions/acknowledged',
                  params: {
                    notifications: { toolsListChanged: true },
                    _meta: { 'io.modelcontextprotocol/subscriptionId': 1 },
                  },
                })}\n\n`,
              ),
            );
            controller.enqueue(encoder.encode(': keep-alive\n\n:\n\n'));
            controller.enqueue(
              encoder.encode(
                `event: message\ndata: ${JSON.stringify({
                  jsonrpc: '2.0',
                  method: 'notifications/tools/list_changed',
                  params: {
                    _meta: { 'io.modelcontextprotocol/subscriptionId': 1 },
                  },
                })}\n\n`,
              ),
            );
            controller.enqueue(
              encoder.encode(
                `event: message\ndata: ${JSON.stringify({
                  jsonrpc: '2.0',
                  id: 1,
                  result: { resultType: 'complete' },
                })}\n\n`,
              ),
            );
            controller.close();
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    });

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialProtocolVersion: LATEST_PROTOCOL_VERSION,
      fetch: customFetch,
    });
    transport.onmessage = message => {
      receivedMessages.push(message);
    };
    transport.onerror = onError;
    await transport.start();

    await transport.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'subscriptions/listen',
      params: {
        notifications: { toolsListChanged: true },
      },
    });

    await vi.waitFor(() => {
      expect(receivedMessages).toHaveLength(3);
    });

    expect(receivedMessages).toEqual([
      {
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { toolsListChanged: true },
          _meta: { 'io.modelcontextprotocol/subscriptionId': 1 },
        },
      },
      {
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
        params: {
          _meta: { 'io.modelcontextprotocol/subscriptionId': 1 },
        },
      },
      {
        jsonrpc: '2.0',
        id: 1,
        result: { resultType: 'complete' },
      },
    ]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('should cancel the SSE stream reader once the terminal JSON-RPC response is received even if the server keeps the stream open', async () => {
    vi.useRealTimers();
    let streamCancelled = false;
    const receivedMessages: unknown[] = [];
    const onError = vi.fn();
    const encoder = new TextEncoder();

    const customFetch = vi.fn(async () => {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `event: message\ndata: ${JSON.stringify({
                  jsonrpc: '2.0',
                  id: 1,
                  result: { resultType: 'complete' },
                })}\n\n`,
              ),
            );
            // Intentionally keep the SSE stream open without calling controller.close()
          },
          cancel() {
            streamCancelled = true;
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    });

    transport = new HttpMCPTransport({
      url: 'http://localhost:4000/mcp',
      initialProtocolVersion: LATEST_PROTOCOL_VERSION,
      fetch: customFetch,
    });
    transport.onmessage = message => {
      receivedMessages.push(message);
    };
    transport.onerror = onError;
    await transport.start();

    await transport.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'subscriptions/listen',
      params: {
        notifications: { toolsListChanged: true },
      },
    });

    await vi.waitFor(() => {
      expect(streamCancelled).toBe(true);
    });
    expect(receivedMessages).toEqual([
      {
        jsonrpc: '2.0',
        id: 1,
        result: { resultType: 'complete' },
      },
    ]);
    expect(onError).not.toHaveBeenCalled();
  });

  describe('resuming SSE responses', () => {
    const encoder = new TextEncoder();
    const url = 'http://localhost:4000/mcp';
    const request = {
      jsonrpc: '2.0' as const,
      id: 1,
      method: 'tools/call',
      params: { name: 'slow' },
    };
    const response = { jsonrpc: '2.0', id: 1, result: { ok: true } };
    const responseEvent = `id: e2\ndata: ${JSON.stringify(response)}\n\n`;

    function sseResponse(
      events: string[],
      { error }: { error?: Error } = {},
    ): Response {
      const chunks = [...events];
      return new Response(
        new ReadableStream<Uint8Array>({
          // pull, so that an error comes after the events have been read
          pull(controller) {
            const event = chunks.shift();
            if (event != null) {
              controller.enqueue(encoder.encode(event));
            } else if (error) {
              controller.error(error);
            } else {
              controller.close();
            }
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }

    function createFetch({
      post,
      resume = () => new Response(null, { status: 405 }),
      listen = () => new Response(null, { status: 405 }),
    }: {
      post: () => Response;
      resume?: () => Response;
      listen?: () => Response;
    }) {
      return vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'POST') return post();
        const headers = init?.headers as Record<string, string>;
        return headers['last-event-id'] ? resume() : listen();
      });
    }

    function resumeHeaders(fetch: ReturnType<typeof createFetch>) {
      return fetch.mock.calls
        .map(([, init]) => init?.headers as Record<string, string>)
        .filter(headers => headers['last-event-id'] != null);
    }

    async function sendRequest(
      fetch: ReturnType<typeof createFetch>,
      authProvider?: OAuthClientProvider,
    ) {
      const messages: unknown[] = [];
      const onError = vi.fn();
      transport = createLegacyHttpTransport({ url, fetch, authProvider });
      transport.onmessage = message => messages.push(message);
      transport.onerror = onError;
      await transport.start();
      await transport.send(request);
      return { messages, onError };
    }

    it('should skip a priming event on an SSE response', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\ndata: \n\n', responseEvent]),
      });

      const { messages, onError } = await sendRequest(fetch);

      await vi.waitFor(() => expect(messages).toEqual([response]));
      expect(onError).not.toHaveBeenCalled();
      expect(resumeHeaders(fetch)).toEqual([]);
    });

    it('should resume with Last-Event-ID after the retry delay when the server closes the connection', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\nretry: 3000\ndata: \n\n']),
        resume: () => sseResponse([responseEvent]),
      });

      const { messages, onError } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(2999);
      expect(resumeHeaders(fetch)).toEqual([]);

      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(messages).toEqual([response]));
      expect(resumeHeaders(fetch)).toMatchObject([
        { accept: 'text/event-stream', 'last-event-id': 'e1' },
      ]);
      expect(onError).not.toHaveBeenCalled();
    });

    it('should resume with Last-Event-ID when the connection drops', async () => {
      const fetch = createFetch({
        post: () =>
          sseResponse(['id: e1\ndata: \n\n'], {
            error: new TypeError('terminated'),
          }),
        resume: () => sseResponse([responseEvent]),
      });

      const { messages, onError } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(1000);
      await vi.waitFor(() => expect(messages).toEqual([response]));
      expect(resumeHeaders(fetch)).toMatchObject([{ 'last-event-id': 'e1' }]);
      expect(onError).not.toHaveBeenCalled();
    });

    it('should end the request after the resume attempts fail', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\ndata: \n\n']),
        resume: () => new Response(null, { status: 503 }),
      });

      const { messages } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(1000 + 1500);
      await vi.waitFor(() =>
        expect(messages).toMatchObject([
          { id: 1, error: { message: expect.stringContaining('SSE stream') } },
        ]),
      );
      expect(resumeHeaders(fetch)).toHaveLength(2);
    });

    it('should end the request when resumed streams keep dropping', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\ndata: \n\n']),
        resume: () => sseResponse([], { error: new TypeError('terminated') }),
      });

      const { messages } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() =>
        expect(messages).toMatchObject([
          { id: 1, error: { message: expect.stringContaining('SSE stream') } },
        ]),
      );
      expect(resumeHeaders(fetch)).toHaveLength(2);
    });

    it('should count a resume response that is not SSE as failed', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\ndata: \n\n']),
        resume: () => new Response('<html></html>', { status: 200 }),
      });

      const { messages } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() =>
        expect(messages).toMatchObject([
          { id: 1, error: { message: expect.stringContaining('SSE stream') } },
        ]),
      );
      expect(resumeHeaders(fetch)).toHaveLength(2);
    });

    it('should stop resuming and expire the session on 404', async () => {
      const onSessionExpired = vi.fn();
      const fetch = createFetch({
        post: () => {
          const response = sseResponse(['id: e1\ndata: \n\n']);
          response.headers.set('mcp-session-id', 's1');
          return response;
        },
        resume: () => new Response(null, { status: 404 }),
      });
      const messages: unknown[] = [];
      const onError = vi.fn();
      transport = createLegacyHttpTransport({ url, fetch, onSessionExpired });
      transport.onmessage = message => messages.push(message);
      transport.onerror = onError;
      await transport.start();
      await transport.send(request);

      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() =>
        expect(messages).toMatchObject([
          { id: 1, error: { message: expect.stringContaining('SSE stream') } },
        ]),
      );
      expect(resumeHeaders(fetch)).toHaveLength(1);
      expect(onSessionExpired).toHaveBeenCalledWith('s1');
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 404 }),
      );
    });

    it('should not resume after the transport is closed', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\nretry: 3000\ndata: \n\n']),
        resume: () => sseResponse([responseEvent]),
      });

      const { messages, onError } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(1000);
      await transport.close();
      await vi.advanceTimersByTimeAsync(5000);

      expect(resumeHeaders(fetch)).toEqual([]);
      expect(messages).toEqual([]);
      expect(onError).not.toHaveBeenCalled();
    });

    it('should keep polling while resumed streams end without events', async () => {
      let polls = 0;
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\ndata: \n\n']),
        resume: () =>
          ++polls < 4 ? sseResponse([]) : sseResponse([responseEvent]),
      });

      const { messages, onError } = await sendRequest(fetch);

      await vi.advanceTimersByTimeAsync(4 * 1000);
      await vi.waitFor(() => expect(messages).toEqual([response]));
      expect(resumeHeaders(fetch)).toHaveLength(4);
      expect(onError).not.toHaveBeenCalled();
    });

    it('should refresh an expired access token when resuming', async () => {
      let tokens: OAuthTokens = {
        access_token: 'expired-token',
        token_type: 'Bearer',
        refresh_token: 'refresh-token',
        authorization_server: 'http://localhost:4000/',
        token_endpoint: 'http://localhost:4000/token',
      };
      const authProvider: OAuthClientProvider = {
        tokens: async () => tokens,
        saveTokens: async newTokens => {
          tokens = newTokens;
        },
        redirectToAuthorization: vi.fn(),
        saveCodeVerifier: vi.fn(),
        codeVerifier: async () => 'verifier',
        redirectUrl: 'http://localhost:4000/callback',
        clientMetadata: { redirect_uris: ['http://localhost:4000/callback'] },
        clientInformation: async () => ({ client_id: 'test-client' }),
      };
      const fetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const { pathname } = new URL(String(input));
          if (pathname === '/.well-known/oauth-protected-resource') {
            return Response.json({
              resource: 'http://localhost:4000',
              authorization_servers: ['http://localhost:4000'],
            });
          }
          if (pathname === '/.well-known/oauth-authorization-server') {
            return Response.json({
              issuer: 'http://localhost:4000',
              authorization_endpoint: 'http://localhost:4000/authorize',
              token_endpoint: 'http://localhost:4000/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
              grant_types_supported: ['refresh_token'],
              token_endpoint_auth_methods_supported: ['none'],
            });
          }
          if (pathname === '/token') {
            return Response.json({
              access_token: 'fresh-token',
              token_type: 'Bearer',
              refresh_token: 'refresh-token-2',
            });
          }
          if (init?.method === 'POST') {
            return sseResponse(['id: e1\ndata: \n\n']);
          }
          const headers = init?.headers as Record<string, string>;
          if (!headers['last-event-id']) {
            return new Response(null, { status: 405 });
          }
          return headers.authorization === 'Bearer expired-token'
            ? new Response(null, {
                status: 401,
                headers: {
                  'www-authenticate':
                    'Bearer resource_metadata="http://localhost:4000/.well-known/oauth-protected-resource"',
                },
              })
            : sseResponse([responseEvent]);
        },
      );

      const { messages, onError } = await sendRequest(fetch, authProvider);

      await vi.advanceTimersByTimeAsync(1000);
      await vi.waitFor(() => expect(messages).toEqual([response]));
      expect(
        resumeHeaders(fetch).map(headers => headers.authorization),
      ).toEqual(['Bearer expired-token', 'Bearer fresh-token']);
      expect(onError).not.toHaveBeenCalled();
    });

    it('should not resume an SSE response without an event ID', async () => {
      const fetch = createFetch({
        post: () => sseResponse(['data: \n\n']),
      });

      const { messages } = await sendRequest(fetch);

      await vi.waitFor(() =>
        expect(messages).toMatchObject([
          { id: 1, error: { message: expect.stringContaining('SSE stream') } },
        ]),
      );
      expect(resumeHeaders(fetch)).toEqual([]);
    });

    it('should not resume an SSE response on protocol 2026-07-28', async () => {
      const messages: unknown[] = [];
      const fetch = createFetch({
        post: () => sseResponse(['id: e1\ndata: \n\n']),
      });
      transport = new HttpMCPTransport({
        url,
        initialProtocolVersion: LATEST_PROTOCOL_VERSION,
        fetch,
      });
      transport.onmessage = message => messages.push(message);
      await transport.start();
      await transport.send(request);

      await vi.waitFor(() =>
        expect(messages).toMatchObject([
          { id: 1, error: { message: expect.stringContaining('SSE stream') } },
        ]),
      );
      expect(resumeHeaders(fetch)).toEqual([]);
    });

    it('should skip a priming event on the inbound SSE stream', async () => {
      const notification = {
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
      };
      const messages: unknown[] = [];
      const onError = vi.fn();
      const fetch = createFetch({
        post: () => sseResponse([responseEvent]),
        listen: () =>
          sseResponse([
            'id: g1\ndata: \n\n',
            `id: g2\ndata: ${JSON.stringify(notification)}\n\n`,
          ]),
      });
      transport = createLegacyHttpTransport({ url, fetch });
      transport.onmessage = message => messages.push(message);
      transport.onerror = onError;

      await transport.start();

      await vi.waitFor(() => expect(messages).toEqual([notification]));
      expect(onError).not.toHaveBeenCalled();
    });
  });
});
