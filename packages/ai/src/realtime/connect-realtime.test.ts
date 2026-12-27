import type { WebSocketConstructor } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import type {
  RealtimeModel,
  RealtimeServerEvent,
} from '../types/realtime-model';
import { connectRealtime } from './connect-realtime';

class MockWebSocket {
  static instances: MockWebSocket[] = [];

  readyState = 0;
  binaryType = 'blob';
  sent: unknown[] = [];
  closedWith: number[] = [];
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(
    readonly url: string | URL,
    readonly protocols?: string | string[],
    readonly options?: { headers?: Record<string, string | undefined> },
  ) {
    MockWebSocket.instances.push(this);
  }

  send(data: unknown) {
    this.sent.push(data);
  }

  close(code?: number) {
    this.closedWith.push(code ?? 1005);
    if (this.readyState === 3) return;
    this.readyState = 3;
    setTimeout(() => this.onclose?.({ code: code ?? 1005, reason: '' }), 0);
  }

  serverOpen() {
    this.readyState = 1;
    this.onopen?.({});
  }

  serverSend(frame: unknown) {
    this.onmessage?.({
      data: typeof frame === 'string' ? frame : JSON.stringify(frame),
    });
  }

  serverClose(code: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const webSocket = MockWebSocket as unknown as WebSocketConstructor;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const lastSocket = () => MockWebSocket.instances.at(-1)!;

function createModel(overrides: Partial<RealtimeModel> = {}): RealtimeModel {
  return {
    specificationVersion: 'v4',
    provider: 'test.realtime',
    modelId: 'test-model',
    capabilities: {
      conversation: 'turn-based',
      transports: ['websocket'],
      connections: ['server-websocket'],
    },
    getServerWebSocketConfig: vi.fn(async () => ({
      url: 'wss://example.com/live',
      headers: { 'x-api-key': 'secret' },
      protocols: ['proto'],
    })),
    parseServerEvent: raw => ({
      type: 'custom' as const,
      rawType: 'parsed',
      raw,
    }),
    serializeClientEvent: event => ({ wire: event.type, event }),
    buildSessionConfig: config => config,
    ...overrides,
  };
}

async function open(
  options: Partial<Parameters<typeof connectRealtime>[0]> = {},
) {
  const connecting = connectRealtime({
    model: createModel(),
    webSocket,
    ...options,
  });
  await flush();
  const socket = lastSocket();
  socket.serverOpen();
  const connection = await connecting;
  return { connection, socket };
}

async function collect(events: AsyncIterable<RealtimeServerEvent>) {
  const result: RealtimeServerEvent[] = [];
  for await (const event of events) result.push(event);
  return result;
}

describe('connectRealtime', () => {
  it('connects with the model server config and the intent', async () => {
    const model = createModel();
    const { socket } = await open({ model, intent: 'conversation' });

    expect(model.getServerWebSocketConfig).toHaveBeenCalledWith({
      intent: 'conversation',
    });
    expect(socket.url).toBe('wss://example.com/live');
    expect(socket.protocols).toEqual(['proto']);
    expect(socket.options?.headers).toEqual({ 'x-api-key': 'secret' });
  });

  it.each([
    [undefined, 'session-update'],
    ['session-update', 'session-update'],
    ['session-start', 'session-start'],
  ] as const)(
    'sends the session config as the %s startup event',
    async (startup, expected) => {
      const model = createModel({
        capabilities: {
          conversation: 'continuous',
          transports: ['websocket'],
          connections: ['server-websocket'],
          ...(startup != null ? { startup } : {}),
        },
      });
      const { socket } = await open({
        model,
        sessionConfig: { instructions: 'Be brief.' },
      });

      expect(socket.sent).toEqual([
        JSON.stringify({
          wire: expected,
          event: { type: expected, config: { instructions: 'Be brief.' } },
        }),
      ]);
    },
  );

  it.each(['session-update', 'session-start'] as const)(
    'starts with an empty config for %s when sessionConfig is omitted',
    async startup => {
      const model = createModel({
        capabilities: {
          conversation: 'continuous',
          transports: ['websocket'],
          startup,
        },
      });
      const { socket } = await open({ model });
      expect(socket.sent).toEqual([
        JSON.stringify({ wire: startup, event: { type: startup, config: {} } }),
      ]);
    },
  );

  it('lets the caller start the session manually with sessionConfig: false', async () => {
    const { connection, socket } = await open({ sessionConfig: false });
    expect(socket.sent).toEqual([]);
    const event = {
      type: 'session-update',
      config: { instructions: 'Be brief.' },
    } as const;
    await connection.send(event);
    expect(socket.sent).toEqual([JSON.stringify({ wire: event.type, event })]);
  });

  it('sends events in call order and skips events serialized to null', async () => {
    const model = createModel({
      serializeClientEvent: async event => {
        if (event.type === 'input-audio-append') {
          await new Promise(resolve => setTimeout(resolve, 10));
          return { audio: event.audio };
        }
        if (event.type === 'response-create') return null;
        if (event.type === 'input-audio-commit') return 'finalize';
        if (event.type === 'input-audio-clear') return new Uint8Array([1, 2]);
        return { type: event.type };
      },
    });
    const { connection, socket } = await open({ model, sessionConfig: false });

    await Promise.all([
      connection.send({ type: 'input-audio-append', audio: 'AA==' }),
      connection.send({ type: 'response-create' }),
      connection.send({ type: 'input-audio-commit' }),
      connection.send({ type: 'input-audio-clear' }),
    ]);

    expect(socket.sent).toEqual([
      JSON.stringify({ audio: 'AA==' }),
      'finalize',
      new Uint8Array([1, 2]),
    ]);
  });

  it('rejects sends that fail to serialize without blocking later sends', async () => {
    const model = createModel({
      serializeClientEvent: event => {
        if (event.type === 'session-start') throw new Error('unsupported');
        return { type: event.type };
      },
    });
    const { connection, socket } = await open({ model, sessionConfig: false });

    await expect(
      connection.send({ type: 'session-start', config: {} }),
    ).rejects.toThrow('unsupported');
    await connection.send({ type: 'response-create' });
    expect(socket.sent).toEqual([JSON.stringify({ type: 'response-create' })]);
  });

  it('yields parsed events from a per-connection parser and ends on a normal close', async () => {
    const parsers: number[] = [];
    const model = createModel({
      createServerEventParser: () => {
        const id = parsers.push(parsers.length + 1);
        return raw => [
          { type: 'custom', rawType: `parser-${id}`, raw },
          { type: 'custom', rawType: `parser-${id}-second`, raw },
        ];
      },
    });
    const { connection, socket } = await open({ model });

    socket.serverSend({ n: 1 });
    socket.serverSend({ n: 2 });
    await flush();
    socket.serverClose(1000);

    expect(await collect(connection.events)).toEqual([
      { type: 'custom', rawType: 'parser-1', raw: { n: 1 } },
      { type: 'custom', rawType: 'parser-1-second', raw: { n: 1 } },
      { type: 'custom', rawType: 'parser-1', raw: { n: 2 } },
      { type: 'custom', rawType: 'parser-1-second', raw: { n: 2 } },
    ]);
    expect(parsers).toHaveLength(1);
  });

  it('calls parseServerEvent on the model when it has no per-connection parser', async () => {
    const model = createModel({
      parseServerEvent(this: RealtimeModel, raw: unknown) {
        return { type: 'custom' as const, rawType: this.modelId, raw };
      },
    });
    const { connection, socket } = await open({ model });

    socket.serverSend({ n: 1 });
    await flush();
    socket.serverClose(1000);

    expect(await collect(connection.events)).toEqual([
      { type: 'custom', rawType: 'test-model', raw: { n: 1 } },
    ]);
  });

  it('delivers events to a consumer that is already waiting', async () => {
    const { connection, socket } = await open();
    const iterator = connection.events[Symbol.asyncIterator]();
    const next = iterator.next();

    socket.serverSend({ n: 1 });

    await expect(next).resolves.toEqual({
      value: { type: 'custom', rawType: 'parsed', raw: { n: 1 } },
      done: false,
    });
  });

  it('throws from the events after an abnormal close', async () => {
    const { connection, socket } = await open();
    socket.serverSend({ n: 1 });
    await flush();
    socket.serverClose(1008, 'policy violation');

    const events: RealtimeServerEvent[] = [];
    await expect(async () => {
      for await (const event of connection.events) events.push(event);
    }).rejects.toThrow(
      'Realtime WebSocket closed with code 1008: policy violation',
    );
    expect(events).toHaveLength(1);
  });

  it('throws from the events and closes the socket on invalid JSON', async () => {
    const { connection, socket } = await open();
    socket.serverSend('not json');
    await flush();

    await expect(collect(connection.events)).rejects.toThrow(
      'Invalid JSON in realtime server message',
    );
    expect(socket.closedWith).toEqual([1000]);
  });

  it('answers provider health checks', async () => {
    const model = createModel({
      getHealthCheckResponse: raw =>
        (raw as { type?: string }).type === 'ping' ? { type: 'pong' } : null,
    });
    const { socket } = await open({ model, sessionConfig: false });

    socket.serverSend({ type: 'ping' });
    socket.serverSend({ type: 'other' });
    await flush();

    expect(socket.sent).toEqual([JSON.stringify({ type: 'pong' })]);
  });

  it('closes the connection when the consumer stops iterating early', async () => {
    const { connection, socket } = await open();
    socket.serverSend({ n: 1 });
    socket.serverSend({ n: 2 });
    await flush();

    for await (const event of connection.events) {
      expect(event).toMatchObject({ raw: { n: 1 } });
      break;
    }

    expect(socket.closedWith).toEqual([1000]);
    await connection.close();
  });

  it('serves overlapping reads in order and settles pending reads on return', async () => {
    const { connection, socket } = await open();
    const iterator = connection.events[Symbol.asyncIterator]();
    const reads = [iterator.next(), iterator.next(), iterator.next()];
    socket.serverSend({ n: 1 });
    socket.serverSend({ n: 2 });
    await flush();
    await iterator.return?.();
    expect(await Promise.all(reads)).toMatchObject([
      { value: { raw: { n: 1 } } },
      { value: { raw: { n: 2 } } },
      { done: true },
    ]);
  });

  it('rejects every pending read on failure', async () => {
    const { connection, socket } = await open();
    const iterator = connection.events[Symbol.asyncIterator]();
    const reads = [iterator.next(), iterator.next()];
    socket.serverClose(1011);
    await Promise.all(reads.map(read => expect(read).rejects.toThrow('1011')));
  });

  it('allows iterating the events only once', async () => {
    const { connection } = await open();
    connection.events[Symbol.asyncIterator]();
    expect(() => connection.events[Symbol.asyncIterator]()).toThrow(
      'only be iterated once',
    );
  });

  describe('close', () => {
    it('closes the socket for models without session-close finalization', async () => {
      const { connection, socket } = await open({ sessionConfig: false });
      await connection.close();

      expect(socket.sent).toEqual([]);
      expect(socket.closedWith).toEqual([1000]);
      expect(await collect(connection.events)).toEqual([]);
    });

    it('sends session-close and waits for the provider to close', async () => {
      const model = createModel({
        capabilities: {
          conversation: 'turn-based',
          transports: ['websocket'],
          connections: ['server-websocket'],
          finalization: 'session-close',
        },
      });
      const { connection, socket } = await open({
        model,
        sessionConfig: false,
      });

      let closed = false;
      const closing = connection.close().then(() => {
        closed = true;
      });
      await flush();
      expect(socket.sent).toEqual([
        JSON.stringify({
          wire: 'session-close',
          event: { type: 'session-close' },
        }),
      ]);
      expect(closed).toBe(false);

      socket.serverSend({ final: true });
      await flush();
      socket.serverClose(1000);
      await closing;

      expect(socket.closedWith).toEqual([]);
      expect(await collect(connection.events)).toEqual([
        { type: 'custom', rawType: 'parsed', raw: { final: true } },
      ]);
    });

    it('accepts a dropped transport after requesting direct closure', async () => {
      const { connection, socket } = await open();
      const closing = connection.close();
      socket.serverClose(1006);
      await closing;
      expect(await collect(connection.events)).toEqual([]);
    });

    it('shares the first close deadline and rejects new sends during shutdown', async () => {
      const { connection, socket } = await open({
        sessionConfig: false,
        model: createModel({
          capabilities: {
            conversation: 'turn-based',
            transports: ['websocket'],
            finalization: 'session-close',
          },
        }),
      });
      const closing = connection.close();
      expect(connection.close({ timeoutMs: 0 })).toBe(closing);
      await expect(
        connection.send({ type: 'session-update', config: {} }),
      ).rejects.toThrow('not open');
      await flush();
      expect(socket.sent).toHaveLength(1);
      socket.serverClose(1000);
      await closing;
      expect(await collect(connection.events)).toEqual([]);
    });

    it('reports abnormal closure during finalization', async () => {
      const { connection, socket } = await open({
        model: createModel({
          capabilities: {
            conversation: 'turn-based',
            transports: ['websocket'],
            finalization: 'session-close',
          },
        }),
      });
      const closing = connection.close();
      await flush();
      socket.serverClose(1011, 'finalization failed');
      await closing;
      await expect(collect(connection.events)).rejects.toThrow(
        'finalization failed',
      );
    });

    it('reports a failed finalization send without waiting for timeout', async () => {
      const { connection, socket } = await open({
        sessionConfig: false,
        model: createModel({
          capabilities: {
            conversation: 'turn-based',
            transports: ['websocket'],
            finalization: 'session-close',
          },
          serializeClientEvent: () => {
            throw new Error('cannot finalize');
          },
        }),
      });
      await connection.close();
      expect(socket.closedWith).toEqual([1000]);
      await expect(collect(connection.events)).rejects.toThrow(
        'cannot finalize',
      );
    });

    it('bounds finalization even behind a stalled send', async () => {
      const { connection, socket } = await open({
        sessionConfig: false,
        model: createModel({
          capabilities: {
            conversation: 'turn-based',
            transports: ['websocket'],
            finalization: 'session-close',
          },
          serializeClientEvent: () => new Promise<never>(() => {}),
        }),
      });
      void connection.send({ type: 'session-update', config: {} });
      await connection.close({ timeoutMs: 5 });
      expect(socket.closedWith).toEqual([1000]);
      await expect(collect(connection.events)).rejects.toThrow('timed out');
    });

    it('forces the close when the provider does not close in time', async () => {
      const model = createModel({
        capabilities: {
          conversation: 'turn-based',
          transports: ['websocket'],
          connections: ['server-websocket'],
          finalization: 'session-close',
        },
      });
      const { connection, socket } = await open({ model });

      const closing = connection.close({ timeoutMs: 5 });
      socket.serverSend({ final: true });
      await closing;

      expect(socket.closedWith).toEqual([1000]);
      const iterator = connection.events[Symbol.asyncIterator]();
      await expect(iterator.next()).resolves.toMatchObject({
        value: { raw: { final: true } },
      });
      await expect(iterator.next()).rejects.toThrow('timed out');
    });

    it('resolves immediately when already closed', async () => {
      const { connection, socket } = await open();
      socket.serverClose(1000);
      await flush();
      await connection.close();
      expect(socket.closedWith).toEqual([]);
    });
  });

  describe('connecting', () => {
    it.each([
      [{ getServerWebSocketConfig: undefined }],
      [
        {
          capabilities: {
            conversation: 'turn-based' as const,
            transports: ['websocket' as const],
            connections: ['client-secret-websocket' as const],
          },
        },
      ],
    ])(
      'rejects models without server-owned connections %#',
      async overrides => {
        await expect(
          connectRealtime({ model: createModel(overrides), webSocket }),
        ).rejects.toThrow(
          'server-owned WebSocket connections for test.realtime realtime model test-model',
        );
      },
    );

    it('rejects when the socket closes before opening', async () => {
      const connecting = connectRealtime({ model: createModel(), webSocket });
      await flush();
      lastSocket().onerror?.({});
      lastSocket().serverClose(1006);

      await expect(connecting).rejects.toThrow(
        'Realtime WebSocket failed to connect',
      );
    });

    it('rejects when the signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort(new Error('stop'));
      await expect(
        connectRealtime({
          model: createModel(),
          webSocket,
          abortSignal: controller.signal,
        }),
      ).rejects.toThrow('stop');
    });

    it('closes the connection when the signal aborts after opening', async () => {
      const controller = new AbortController();
      const { connection, socket } = await open({
        abortSignal: controller.signal,
      });

      controller.abort(new Error('session timed out'));
      await flush();

      expect(socket.closedWith).toEqual([1000]);
      await expect(collect(connection.events)).rejects.toThrow(
        'session timed out',
      );
    });

    it('rejects and closes when the startup event fails to serialize', async () => {
      const model = createModel({
        serializeClientEvent: () => {
          throw new Error('bad config');
        },
      });
      const connecting = connectRealtime({
        model,
        webSocket,
        sessionConfig: {},
      });
      await flush();
      const socket = lastSocket();
      socket.serverOpen();

      await expect(connecting).rejects.toThrow('bad config');
      expect(socket.closedWith).toEqual([1000]);
    });
  });
});
