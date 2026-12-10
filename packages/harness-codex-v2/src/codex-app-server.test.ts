import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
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

    /**
     * Handles a notification, and settles once it was processed, as the drive
     * does with its notification queue.
     */
    onNotification?: (
      notification: CodexAppServerNotification,
    ) => void | Promise<void>;
    onMessage?: (
      message: Record<string, unknown>,
      fake: ReturnType<typeof createFakeProcess>,
    ) => void;
    blockWrites?: () => boolean;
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
    sandboxSession: { spawn: spawn as SandboxSession['spawn'] },
    command: 'codex app-server --stdio',
    workingDirectory: '/work',
    env: { CODEX_HOME: '/home/user/.codex' },
    clientInfo: { name: 'test', version: '1.0.0' },
    onNotification: notification => {
      notifications.push(notification);
      return options.onNotification?.(notification);
    },
    onRequest: options.onRequest ?? (async () => ({})),
  });
  return { server, fake, spawn, notifications };
}

/**
 * App-server requests that may wait for an answer at once, notifications that
 * may wait for their handler at once, messages that may queue behind a write
 * that did not settle, and bytes of those queued messages. The tests mirror
 * the limits of the transport to assert that it fails the connection beyond
 * them.
 */
const OUTSTANDING_REQUEST_LIMIT = 64;
const OUTSTANDING_REQUEST_CHARS_LIMIT = 32 * 1024 * 1024;
const PENDING_NOTIFICATION_LIMIT = 10_000;
const QUEUED_NOTIFICATION_CHARS_LIMIT = 8 * 1024 * 1024;
const QUEUED_WRITE_LIMIT = 256;
const QUEUED_WRITE_BYTE_LIMIT = 32 * 1024 * 1024;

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

  test('fails the connection on a message beyond the size limit within one chunk', async () => {
    const { server, fake } = await startServer();
    const pending = server.request({ method: 'thread/start' });

    await fake.sendRaw(`${'x'.repeat(16 * 1024 * 1024 + 1)}\n`);

    await expect(pending).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server wrote an oversized message.]`,
    );
    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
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

  test('writes one message larger than the byte limit when nothing waits', async () => {
    const { server, fake } = await startServer();
    const text = 'x'.repeat(QUEUED_WRITE_BYTE_LIMIT + 1);

    // A prompt or a tool result with inline images can be larger than the
    // budget on its own, which must not fail the connection.
    server.notify({ method: 'initialized', params: { text } });
    await vi.waitFor(() => expect(fake.messages).toHaveLength(3));

    // The exemption is released with its write, so another large message
    // passes as well.
    server.notify({ method: 'initialized', params: { text } });
    await vi.waitFor(() => expect(fake.messages).toHaveLength(4));
    expect(fake.messages.at(-1)?.params).toEqual({ text });
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('writes one message larger than the byte limit behind the message in flight', async () => {
    let blocked = false;
    const { server, fake } = await startServer({ blockWrites: () => blocked });
    blocked = true;

    // The first message waits in its write; the large message queues behind it
    // without failing the connection, because nothing else queues there.
    server.notify({ method: 'initialized' });
    server.notify({
      method: 'initialized',
      params: { text: 'x'.repeat(QUEUED_WRITE_BYTE_LIMIT + 1) },
    });

    await new Promise(resolve => setTimeout(resolve, 50));
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('writes a message behind one that is larger than the byte limit', async () => {
    let blocked = false;
    const { server, fake } = await startServer({ blockWrites: () => blocked });
    blocked = true;

    // The large message is exempt from the budget, so the small message behind
    // it still fits the budget and does not fail the connection.
    server.notify({ method: 'initialized' });
    server.notify({
      method: 'initialized',
      params: { text: 'x'.repeat(QUEUED_WRITE_BYTE_LIMIT + 1) },
    });
    server.notify({ method: 'initialized', params: { small: true } });

    await new Promise(resolve => setTimeout(resolve, 50));
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('writes a second message larger than the byte limit behind the one in flight', async () => {
    // The messages of the handshake are written first, so that the large
    // message below is the one in flight.
    let writes = 0;
    const { server, fake } = await startServer({
      blockWrites: () => {
        writes++;
        return writes > 2;
      },
    });
    await vi.waitFor(() => expect(fake.messages).toHaveLength(2));
    await new Promise(resolve => setTimeout(resolve, 10));

    // The message in flight is exempt from the budget, so a second large
    // message with nothing queued behind it does not fail the connection.
    const text = 'x'.repeat(QUEUED_WRITE_BYTE_LIMIT + 1);
    server.notify({ method: 'initialized', params: { text } });
    server.notify({ method: 'initialized', params: { text } });

    await new Promise(resolve => setTimeout(resolve, 50));
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('fails the connection once messages behind a stalled large one exceed the byte limit', async () => {
    let blocked = false;
    const { server, fake } = await startServer({ blockWrites: () => blocked });
    blocked = true;

    // The message in flight is exempt, but the messages behind it still count
    // against the budget and fail the connection when they exceed it.
    server.notify({
      method: 'initialized',
      params: { text: 'x'.repeat(QUEUED_WRITE_BYTE_LIMIT + 1) },
    });
    const text = 'x'.repeat(4 * 1024 * 1024);
    for (let i = 0; i < 12; i++) {
      server.notify({ method: 'initialized', params: { text } });
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server stopped reading its stdin.]`,
    );
  });

  test('fails the connection on a second message that is larger than the byte limit', async () => {
    let blocked = false;
    const { server, fake } = await startServer({ blockWrites: () => blocked });
    blocked = true;

    // One oversized message may wait behind the message in flight; a second one
    // fails the connection.
    const text = 'x'.repeat(QUEUED_WRITE_BYTE_LIMIT + 1);
    server.notify({ method: 'initialized' });
    server.notify({ method: 'initialized', params: { text } });
    server.notify({ method: 'initialized', params: { text } });

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server stopped reading its stdin.]`,
    );
  });

  test('fails the connection once replies queued behind a stalled stdin exceed their byte limit', async () => {
    let blocked = false;
    // The handler mirrors the drive and rejects unknown methods, so the error
    // reply echoes the method of the request and is about a megabyte long.
    const method = `flood/${'m'.repeat(1024 * 1024)}`;
    const answered: string[] = [];
    const { server, fake } = await startServer({
      blockWrites: () => blocked,
      onRequest: async request => {
        answered.push(request.method);
        throw new Error(
          `Unsupported Codex app-server request: ${request.method}`,
        );
      },
    });
    blocked = true;

    // A process that stops reading its stdin makes every reply wait behind the
    // first write. Each answered request queues about a megabyte, so the
    // queued replies reach the byte limit after a few dozen requests.
    for (let i = 0; i < 60; i++) {
      // The client stops reading once the connection fails, which rejects the
      // writes of the flood lines that are still queued.
      void fake.send({ id: `request-${i}`, method }).catch(() => {});
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server stopped reading its stdin.]`,
    );
    // Later requests of the flood are neither answered nor retained.
    expect(answered.length).toBeGreaterThan(0);
    expect(answered.length).toBeLessThanOrEqual(
      QUEUED_WRITE_BYTE_LIMIT / method.length + 2,
    );
    await expect(
      server.request({ method: 'thread/start' }),
    ).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Codex app-server stopped reading its stdin.]`,
    );
  });

  test('fails the connection once more replies than may queue wait behind a stalled stdin', async () => {
    let blocked = false;
    const { server, fake } = await startServer({ blockWrites: () => blocked });
    blocked = true;

    // The replies are small, so the count of queued messages reaches its limit
    // before their bytes reach the byte limit.
    for (let i = 0; i < QUEUED_WRITE_LIMIT + 100; i++) {
      void fake
        .send({ id: `request-${i}`, method: 'mock/answer' })
        .catch(() => {});
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server stopped reading its stdin.]`,
    );
  });

  test('fails the connection once request parameters waiting for an answer exceed their budget', async () => {
    const never = new Promise<unknown>(() => {});
    const { server, fake } = await startServer({
      onRequest: async () => never,
    });

    // The first request passes with nothing else waiting; the requests behind
    // it reach the size budget after a few of them.
    const text = 'x'.repeat(OUTSTANDING_REQUEST_CHARS_LIMIT / 8);
    for (let i = 0; i < 12; i++) {
      void fake
        .send({
          id: `request-${i}`,
          method: 'item/tool/call',
          params: { text },
        })
        .catch(() => {});
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server sent too many requests at once.]`,
    );
  });

  test('answers more request parameters in total than may wait at once', async () => {
    const waiters = new Map<string, () => void>();
    const { fake } = await startServer({
      onMessage: message => {
        if (message.result == null) return;
        waiters.get(String(message.id))?.();
      },
    });

    // Each answer releases the parameters of its request, so one connection
    // answers more of them in total than may wait at once together.
    const text = 'x'.repeat(OUTSTANDING_REQUEST_CHARS_LIMIT / 4);
    for (let i = 0; i < 6; i++) {
      const id = `request-${i}`;
      const answered = new Promise<void>(resolve => waiters.set(id, resolve));
      await fake.send({ id, method: 'item/tool/call', params: { text } });
      await answered;
    }

    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('fails the connection when too many requests wait for their answer at once', async () => {
    const never = new Promise<unknown>(() => {});
    const { server, fake } = await startServer({
      onRequest: async () => never,
    });

    // No answer settles, so the outstanding requests grow with every request
    // until the connection fails.
    for (let i = 0; i < OUTSTANDING_REQUEST_LIMIT + 1; i++) {
      await fake.send({ id: `request-${i}`, method: 'item/tool/call' });
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server sent too many requests at once.]`,
    );
  });

  test('answers many sequential and concurrent requests below the limits', async () => {
    const { server, fake } = await startServer({
      onMessage: (message, fake) => {
        void fake.send({ id: message.id, result: { echo: message.params } });
      },
    });

    for (let i = 0; i < 50; i++) {
      await expect(
        server.request({ method: 'thread/start', params: { i } }),
      ).resolves.toEqual({ echo: { i } });
    }
    const burst = await Promise.all(
      Array.from({ length: OUTSTANDING_REQUEST_LIMIT - 1 }, (_, i) =>
        server.request({ method: 'thread/start', params: { i } }),
      ),
    );
    expect(burst).toHaveLength(OUTSTANDING_REQUEST_LIMIT - 1);
    await expect(
      server.request({
        method: 'thread/start',
        params: { text: 'x'.repeat(1024 * 1024) },
      }),
    ).resolves.toEqual({ echo: { text: 'x'.repeat(1024 * 1024) } });
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('answers more server requests than may wait at once over one connection', async () => {
    const answers = new Map<string, unknown>();
    const waiters = new Map<string, () => void>();
    const { fake } = await startServer({
      onRequest: async () => ({ success: true }),
      onMessage: message => {
        if (message.result == null) return;
        const id = String(message.id);
        answers.set(id, message.result);
        waiters.get(id)?.();
      },
    });

    // Each request is answered before the next one arrives, so the released
    // slots keep the number of requests waiting for their answer low.
    for (let i = 0; i < OUTSTANDING_REQUEST_LIMIT * 3; i++) {
      const id = `request-${i}`;
      const answered = new Promise<void>(resolve => waiters.set(id, resolve));
      await fake.send({ id, method: 'thread/start' });
      await answered;
    }

    expect(answers.size).toBe(OUTSTANDING_REQUEST_LIMIT * 3);
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('fails the connection when too many notifications wait for their handler at once', async () => {
    const waiting = new Promise<void>(() => {});
    const { server, fake, notifications } = await startServer({
      onNotification: () => waiting,
    });

    // No handler settles, so the waiting notifications grow with every
    // notification until the connection fails.
    for (let i = 0; i < PENDING_NOTIFICATION_LIMIT + 1; i++) {
      await fake.send({ method: 'turn/started', params: { n: i } });
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server sent too many notifications at once.]`,
    );
    // The notification that reaches the limit was passed on before the check,
    // and fails with the connection.
    expect(notifications).toHaveLength(PENDING_NOTIFICATION_LIMIT + 1);
  });

  test('fails the connection once notifications queued behind a slow handler exceed their byte limit', async () => {
    const waiting = new Promise<void>(() => {});
    const { server, fake, notifications } = await startServer({
      onNotification: () => waiting,
    });

    // Each notification is about a megabyte, and the handler of the first one
    // never settles, so the notifications behind it reach the byte limit after
    // a few notifications.
    const text = 'x'.repeat(1024 * 1024);
    for (let i = 0; i < 20; i++) {
      void fake
        .send({
          method: 'item/agentMessage/delta',
          params: { itemId: 'msg-1', delta: text },
        })
        .catch(() => {});
    }

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server sent too many notifications at once.]`,
    );
    // The notifications behind the one whose handler waits stay within the
    // byte limit; later ones of the flood are not retained.
    expect(notifications.length).toBeLessThanOrEqual(
      QUEUED_NOTIFICATION_CHARS_LIMIT / text.length + 2,
    );
  });

  test('does not count notifications that the handler drops', async () => {
    const { fake, notifications } = await startServer({
      // The drive drops notifications it does not process, which therefore do
      // not wait for anything.
      onNotification: () => undefined,
    });

    for (let i = 0; i < PENDING_NOTIFICATION_LIMIT + 100; i++) {
      await fake.send({
        method: 'item/commandExecution/outputDelta',
        params: { i },
      });
    }

    expect(notifications).toHaveLength(PENDING_NOTIFICATION_LIMIT + 100);
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('passes a notification behind one that is larger than the queue budget', async () => {
    const waiting = new Promise<void>(() => {});
    const { fake, notifications } = await startServer({
      // No handler settles, so the notifications queue behind the first one.
      onNotification: () => waiting,
    });

    // The handler of the first notification waits, the large one is exempt from
    // the budget, and the small one behind it still fits the budget.
    await fake.send({ method: 'turn/started', params: { n: 0 } });
    await fake.send({
      method: 'item/completed',
      params: { n: 1, output: 'x'.repeat(QUEUED_NOTIFICATION_CHARS_LIMIT + 1) },
    });
    await fake.send({ method: 'item/started', params: { n: 2 } });

    await vi.waitFor(() => expect(notifications).toHaveLength(3));
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('fails the connection on a second notification larger than the queue budget', async () => {
    const waiting = new Promise<void>(() => {});
    const { server, fake } = await startServer({
      onNotification: () => waiting,
    });

    // One oversized notification is exempt behind the front; a second one fails
    // the connection.
    const output = 'x'.repeat(QUEUED_NOTIFICATION_CHARS_LIMIT + 1);
    await fake.send({ method: 'turn/started' });
    await fake.send({ method: 'item/completed', params: { output } });
    await fake.send({ method: 'item/completed', params: { output } });

    await vi.waitFor(() => expect(fake.kill).toHaveBeenCalledTimes(1));
    await expect(server.closed).resolves.toMatchInlineSnapshot(
      `[Error: Codex app-server sent too many notifications at once.]`,
    );
  });

  test('does not fail a full queue for a notification that the handler drops', async () => {
    const waiting = new Promise<void>(() => {});
    const { fake } = await startServer({
      // The first notification waits, so the queue fills up behind it; the
      // dropped notification must not count toward the budget.
      onNotification: notification =>
        (notification.params as { drop?: boolean }).drop === true
          ? undefined
          : waiting,
    });

    const text = 'x'.repeat(1024 * 1024);
    for (let i = 0; i < 7; i++) {
      await fake.send({ method: 'item/agentMessage/delta', params: { text } });
    }
    await fake.send({
      method: 'item/commandExecution/outputDelta',
      params: { drop: true, text: 'x'.repeat(4 * 1024 * 1024) },
    });

    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('passes one notification that is larger than the queue budget', async () => {
    const waiting = new Promise<void>(() => {});
    const { fake, notifications } = await startServer({
      // The handler of the first notification waits, so the large one queues
      // behind it.
      onNotification: notification =>
        (notification.params as { n: number }).n === 0 ? waiting : undefined,
    });

    await fake.send({ method: 'turn/started', params: { n: 0 } });
    await fake.send({
      method: 'item/completed',
      params: { n: 1, output: 'x'.repeat(QUEUED_NOTIFICATION_CHARS_LIMIT + 1) },
    });

    await vi.waitFor(() => expect(notifications).toHaveLength(2));
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('passes on more notifications in total than may wait at once in their order', async () => {
    const processed: number[] = [];
    const { fake } = await startServer({
      onNotification: async notification => {
        processed.push((notification.params as { n: number }).n);
      },
    });

    // A handler that settles releases its slot, so one connection passes on
    // far more notifications and notification bytes than may wait at once.
    const text = 'x'.repeat(1024 * 1024);
    for (let i = 0; i < 12; i++) {
      await fake.send({
        method: 'item/agentMessage/delta',
        params: { n: i, delta: text },
      });
    }
    for (let i = 0; i < PENDING_NOTIFICATION_LIMIT / 2; i++) {
      await fake.send({ method: 'turn/started', params: { n: 12 + i } });
    }

    await vi.waitFor(() =>
      expect(processed).toHaveLength(12 + PENDING_NOTIFICATION_LIMIT / 2),
    );
    expect(processed).toEqual(processed.map((_, index) => index));
    expect(fake.kill).not.toHaveBeenCalled();
  });

  test('writes more than the byte limit in total to a process that reads its stdin', async () => {
    const { server, fake } = await startServer({
      onMessage: (message, fake) => {
        void fake.send({ id: message.id, result: { id: message.id } });
      },
    });

    // The messages are written one after another, so the released bytes keep
    // the queue below its limit although their total exceeds it.
    const totalBytes = QUEUED_WRITE_BYTE_LIMIT * 1.1;
    const messageBytes = 1024 * 1024;
    for (let i = 0; i < Math.ceil(totalBytes / messageBytes); i++) {
      await expect(
        server.request({
          method: 'thread/start',
          params: { text: 'x'.repeat(messageBytes) },
        }),
      ).resolves.toEqual({ id: i + 2 });
    }

    expect(fake.kill).not.toHaveBeenCalled();
  });
});
