import { describe, expect, test, vi } from 'vitest';
import {
  CodexAppServer,
  type CodexAppServerNotification,
  type CodexAppServerRequest,
} from './codex-app-server';

/**
 * Fake app-server process: records the messages the client writes and lets
 * the test write stdout and stderr.
 */
function createFakeProcess(options: {
  onMessage?: (message: Record<string, unknown>) => void;

  /**
   * Whether writes to stdin block forever, as when the process stops
   * reading.
   */
  blockWrites?: () => boolean;
}) {
  const stdout = new TransformStream<Uint8Array, Uint8Array>();
  const stderr = new TransformStream<Uint8Array, Uint8Array>();
  const stdoutWriter = stdout.writable.getWriter();
  const stderrWriter = stderr.writable.getWriter();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const messages: Array<Record<string, unknown>> = [];
  let buffer = '';
  const kill = vi.fn(async () => {
    await stdoutWriter.close().catch(() => {});
    await stderrWriter.close().catch(() => {});
  });
  const process = {
    stdin: new WritableStream<Uint8Array>({
      write(chunk) {
        if (options.blockWrites?.() === true) return new Promise(() => {});
        buffer += decoder.decode(chunk, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline !== -1) {
          const message = JSON.parse(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          messages.push(message);
          options.onMessage?.(message);
          newline = buffer.indexOf('\n');
        }
      },
    }),
    stdout: stdout.readable,
    stderr: stderr.readable,
    wait: async () => ({ exitCode: 0 }),
    kill,
  };
  return {
    process,
    messages,
    kill,
    send: (message: Record<string, unknown>) =>
      stdoutWriter.write(encoder.encode(`${JSON.stringify(message)}\n`)),
    sendRaw: (text: string) => stdoutWriter.write(encoder.encode(text)),
    writeStderr: (text: string) => stderrWriter.write(encoder.encode(text)),
    exit: async () => {
      await stderrWriter.close();
      await stdoutWriter.close();
    },
  };
}

/**
 * Starts a client against a fake process that answers `initialize`.
 */
async function startServer(
  options: {
    onRequest?: (request: CodexAppServerRequest) => Promise<unknown>;
    onMessage?: (
      message: Record<string, unknown>,
      fake: ReturnType<typeof createFakeProcess>,
    ) => void;
    blockWrites?: () => boolean;
    maxQueuedWriteBytes?: number;
    maxInflightRequests?: number;
  } = {},
) {
  const notifications: CodexAppServerNotification[] = [];
  const fake: ReturnType<typeof createFakeProcess> = createFakeProcess({
    blockWrites: options.blockWrites,
    onMessage: message => {
      if (message.method === 'initialize') {
        void fake.send({ id: message.id, result: {} });
        return;
      }
      options.onMessage?.(message, fake);
    },
  });
  const spawn = vi.fn(async () => fake.process);
  const server = await CodexAppServer.start({
    sandboxSession: { spawn: spawn },
    command: 'codex app-server --stdio',
    workingDirectory: '/work',
    env: { CODEX_HOME: '/home/user/.codex' },
    clientInfo: { name: 'test', version: '1.0.0' },
    onNotification: notification => notifications.push(notification),
    onRequest: options.onRequest ?? (async () => ({})),
    maxQueuedWriteBytes: options.maxQueuedWriteBytes,
    maxInflightRequests: options.maxInflightRequests,
  });
  return { server, fake, spawn, notifications };
}

describe('CodexAppServer', () => {
  test('spawns the app-server with stdin and completes the handshake', async () => {
    const { fake, spawn } = await startServer();

    expect(spawn.mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "command": "codex app-server --stdio",
            "env": {
              "CODEX_HOME": "/home/user/.codex",
            },
            "stdin": true,
            "workingDirectory": "/work",
          },
        ],
      ]
    `);
    expect(fake.messages).toMatchInlineSnapshot(`
      [
        {
          "id": 1,
          "method": "initialize",
          "params": {
            "capabilities": {
              "experimentalApi": true,
            },
            "clientInfo": {
              "name": "test",
              "version": "1.0.0",
            },
          },
        },
        {
          "method": "initialized",
        },
      ]
    `);
  });

  test('resolves requests with their results and rejects error responses', async () => {
    const { server } = await startServer({
      onMessage: (message, fake) => {
        void fake.send(
          message.method === 'thread/start'
            ? { id: message.id, result: { thread: { id: 'thread-1' } } }
            : { id: message.id, error: { code: -32600, message: 'bad' } },
        );
      },
    });

    await expect(server.request({ method: 'thread/start', params: {} }))
      .resolves.toMatchInlineSnapshot(`
      {
        "thread": {
          "id": "thread-1",
        },
      }
    `);
    await expect(
      server.request({ method: 'turn/start', params: {} }),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[CodexAppServerRequestError: Codex app-server turn/start failed: bad]`,
    );
  });

  test('passes notifications on in order and answers server requests', async () => {
    const onRequest = vi.fn(async (request: CodexAppServerRequest) => {
      if (request.method === 'item/tool/call') return { success: true };
      throw new Error('unsupported request');
    });
    const { fake, notifications } = await startServer({ onRequest });

    await fake.send({ method: 'turn/started', params: { n: 1 } });
    await fake.send({ id: 7, method: 'item/tool/call', params: { n: 2 } });
    await fake.send({ id: 'x', method: 'attestation/generate' });
    await fake.send({ method: 'turn/completed', params: { n: 3 } });
    await vi.waitFor(() => expect(fake.messages).toHaveLength(4));

    expect(notifications).toMatchInlineSnapshot(`
      [
        {
          "method": "turn/started",
          "params": {
            "n": 1,
          },
        },
        {
          "method": "turn/completed",
          "params": {
            "n": 3,
          },
        },
      ]
    `);
    expect(fake.messages.slice(2)).toMatchInlineSnapshot(`
      [
        {
          "id": 7,
          "result": {
            "success": true,
          },
        },
        {
          "error": {
            "code": -32603,
            "message": "unsupported request",
          },
          "id": "x",
        },
      ]
    `);
  });

  test('fails the connection on a malformed message', async () => {
    const { server, fake } = await startServer();
    const pending = server.request({ method: 'thread/start' });

    await fake.sendRaw('not json\n');

    await expect(pending).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server wrote an invalid message.]`,
    );
    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server wrote an invalid message.]`,
    );
    await expect(
      server.request({ method: 'thread/start' }),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server wrote an invalid message.]`,
    );
  });

  test('fails the connection on a message without its line end beyond the size limit', async () => {
    const { server, fake } = await startServer();
    const pending = server.request({ method: 'thread/start' });

    await fake.sendRaw('x'.repeat(16 * 1024 * 1024 + 1));

    await expect(pending).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server wrote an oversized message.]`,
    );
    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
  });

  test('rejects pending requests with the stderr tail once the process exits', async () => {
    const { server, fake } = await startServer();
    const pending = server.request({ method: 'turn/start' });

    await fake.writeStderr('fatal: config error\n');
    await fake.exit();

    await expect(pending).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server exited: fatal: config error]`,
    );
  });

  test('kills the process on close and writes nothing more', async () => {
    const { server, fake } = await startServer();
    const pending = server.request({ method: 'turn/start' });

    await server.close();
    server.notify({ method: 'initialized' });

    await expect(pending).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server connection closed.]`,
    );
    expect(fake.kill).toHaveBeenCalledTimes(1);
    expect(fake.messages.map(message => message.method)).toMatchInlineSnapshot(`
      [
        "initialize",
        "initialized",
      ]
    `);
  });

  test('kills the process on close while a write is blocked', async () => {
    let blocked = false;
    const { server, fake } = await startServer({ blockWrites: () => blocked });
    blocked = true;
    const pending = server.request({ method: 'turn/start' });

    await server.close();

    await expect(pending).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server connection closed.]`,
    );
    expect(fake.kill).toHaveBeenCalledTimes(1);
  });

  test('fails the connection when queued writes exceed maxQueuedWriteBytes behind a stalled pipe', async () => {
    let blocked = false;
    const { server, fake } = await startServer({
      blockWrites: () => blocked,
      maxQueuedWriteBytes: 256,
    });
    blocked = true;
    const pending = server.request({ method: 'turn/start' });
    const burst = Array.from({ length: 10 }, (_, i) =>
      JSON.stringify({
        id: `req-${i}`,
        method: 'item/commandExecution/requestApproval',
        params: {},
      }),
    ).join('\n');
    await fake.sendRaw(`${burst}\n`);

    await expect(pending).rejects.toThrow('write queue exceeded 256 bytes');
    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
  });

  test('fails the connection when concurrent incoming requests exceed maxInflightRequests', async () => {
    const { server, fake } = await startServer({
      onRequest: () => new Promise(() => {}),
      maxInflightRequests: 2,
    });
    const pending = server.request({ method: 'turn/start' });

    await fake.send({ id: 1, method: 'slow/1', params: {} });
    await fake.send({ id: 2, method: 'slow/2', params: {} });
    await fake.send({ id: 3, method: 'slow/3', params: {} });

    await expect(pending).rejects.toThrow(
      'exceeded 2 concurrent incoming requests',
    );
    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
  });
});
