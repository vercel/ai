import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import {
  connectToWebSocket,
  safeParseJSON,
  type WebSocketConstructor,
  type WebSocketLike,
} from '@ai-sdk/provider-utils';
import type {
  RealtimeClientEvent,
  RealtimeModel,
  RealtimeServerEvent,
  RealtimeSessionConfig,
  RealtimeSessionIntent,
} from '../types/realtime-model';

/**
 * A WebSocket class whose constructor accepts headers, such as `WebSocket`
 * from `ws`.
 */
export type RealtimeWebSocketConstructor = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => unknown;

/**
 * A server-owned realtime connection opened by `experimental_connectRealtime`.
 */
export type RealtimeConnection = {
  /**
   * Normalized server events in arrival order. Iterate once. Iteration ends
   * when the socket closes and throws when it closes abnormally or a frame
   * cannot be parsed. Stopping the iteration early closes the connection.
   */
  readonly events: AsyncIterable<RealtimeServerEvent>;

  /**
   * Serializes a normalized client event with the model and sends it. Events
   * are sent in call order. Events the model serializes to `null` are skipped.
   */
  send(event: RealtimeClientEvent): Promise<void>;

  /**
   * Ends the session. Models that finalize with `session-close` receive it
   * first. Waits up to `timeoutMs` (default 15 seconds), including queued sends.
   * The first close call sets the deadline. On failure or timeout,
   * requests socket closure and reports the error via events.
   */
  close(options?: { timeoutMs?: number }): Promise<void>;
};

/**
 * Opens a server-owned WebSocket connection to a realtime model and returns a
 * connection that sends normalized client events and yields normalized server
 * events. The model's server credentials stay on the server.
 *
 * Resolves once the socket is open and, unless `sessionConfig` is false, the
 * model's startup event has been sent.
 */
export async function connectRealtime({
  model,
  sessionConfig = {},
  intent,
  webSocket,
  abortSignal,
}: {
  /** A realtime model that supports server-owned WebSocket connections. */
  model: RealtimeModel;

  /**
   * Sent as the model's startup event (`session-update` or `session-start`)
   * right after the socket opens. Defaults to `{}`. Set to `false` to send
   * the startup event yourself.
   */
  sessionConfig?: RealtimeSessionConfig | false;

  /** Session intent passed to the model. Defaults to the model's default. */
  intent?: RealtimeSessionIntent;

  /**
   * WebSocket implementation. Provider credentials are sent as headers, which
   * the global `WebSocket` of browsers and Node.js does not support; pass a
   * header-capable implementation such as `WebSocket` from `ws`.
   */
  webSocket?: RealtimeWebSocketConstructor;

  /** Rejects while connecting or errors the event iterator after opening. */
  abortSignal?: AbortSignal;
}): Promise<RealtimeConnection> {
  if (
    model.getServerWebSocketConfig == null ||
    (model.capabilities?.connections != null &&
      !model.capabilities.connections.includes('server-websocket'))
  ) {
    throw new UnsupportedFunctionalityError({
      functionality: `server-owned WebSocket connections for ${model.provider} realtime model ${model.modelId}`,
    });
  }

  const options = intent != null ? { intent } : undefined;
  const { url, headers, protocols } =
    await model.getServerWebSocketConfig(options);
  const parse =
    model.createServerEventParser?.() ??
    ((raw: unknown) => model.parseServerEvent(raw));

  let socket: WebSocketLike | undefined;
  let open = false;
  let closing = false;
  let closed = false;
  let sendTail: Promise<void> = Promise.resolve();
  let closeSocket: (code?: number) => void = () => {};
  let finishClose: (() => void) | undefined;
  let closePromise: Promise<void> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  const events = new RealtimeEventQueue(() => {
    closing = true;
    closeSocket(1000);
  });

  const finish = (error?: Error) => {
    if (closed) return;
    closed = true;
    open = false;
    if (error != null) events.fail(error);
    else events.end();
    clearTimeout(closeTimer);
    finishClose?.();
  };

  const write = (wire: unknown) => {
    if (wire == null) return;
    if (socket == null || !open) {
      throw new Error('Realtime connection is not open');
    }
    socket.send(
      typeof wire === 'string' ||
        wire instanceof ArrayBuffer ||
        wire instanceof Uint8Array
        ? wire
        : JSON.stringify(wire),
    );
  };

  const send = (event: RealtimeClientEvent): Promise<void> => {
    const sent = sendTail.then(async () => {
      write(await model.serializeClientEvent(event, options));
    });
    sendTail = sent.catch(() => {});
    return sent;
  };

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const settle = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (error != null) reject(error);
      else resolve();
    };

    const connection = connectToWebSocket({
      url,
      protocols,
      headers,
      // Header-capable constructors such as `ws` match at runtime; their
      // event handler typings are narrower than `WebSocketConstructor`.
      webSocket: webSocket as WebSocketConstructor | undefined,
      abortSignal,
      onOpen: openedSocket => {
        socket = openedSocket;
        open = true;
        if (sessionConfig === false) {
          settle();
          return;
        }
        send({
          type: model.capabilities?.startup ?? 'session-update',
          config: sessionConfig,
        })
          .then(() => settle())
          .catch(error => {
            settle(asError(error));
            closeSocket(1000);
          });
      },
      onMessageText: async text => {
        const parsed = await safeParseJSON({ text });
        if (!parsed.success) {
          throw new Error('Invalid JSON in realtime server message', {
            cause: parsed.error,
          });
        }
        const health = model.getHealthCheckResponse?.(parsed.value);
        if (health != null && open) write(health);
        const result = parse(parsed.value);
        for (const event of Array.isArray(result) ? result : [result]) {
          events.push(event);
        }
      },
      onProcessingError: error => {
        settle(asError(error));
        finish(asError(error));
        closeSocket(1000);
      },
      onSocketError: () => {
        settle(new Error('Realtime WebSocket failed to connect'));
      },
      onClose: ({ code, reason }) => {
        const normal =
          code === 1000 ||
          code === 1005 ||
          (closing && model.capabilities?.finalization !== 'session-close');
        const error = normal
          ? undefined
          : new Error(
              `Realtime WebSocket closed with code ${code ?? 'unknown'}${reason ? `: ${reason}` : ''}`,
            );
        settle(error ?? new Error('Realtime WebSocket closed before opening'));
        finish(error);
      },
      onAbort: reason => {
        closing = true;
        settle(asError(reason));
        closeSocket(1000);
        finish(asError(reason));
      },
    });

    closeSocket = (code?: number) => connection.close(code);
  });

  return {
    events,
    send: event =>
      closing || closed
        ? Promise.reject(new Error('Realtime connection is not open'))
        : send(event),
    close: ({ timeoutMs = 15_000 } = {}) => {
      if (closed) return Promise.resolve();
      if (closePromise != null) return closePromise;
      closePromise = new Promise<void>(resolve => {
        finishClose = resolve;
      });
      const failClose = (error: unknown) => {
        if (closed) return;
        finish(asError(error));
        closeSocket(1000);
      };
      // Include queued sends and serialization in the shutdown deadline.
      closeTimer = setTimeout(
        () => failClose(new Error('Realtime connection close timed out')),
        timeoutMs,
      );
      if (!closing) {
        closing = true;
        if (model.capabilities?.finalization === 'session-close' && open) {
          void send({ type: 'session-close' }).catch(failClose);
        } else {
          closeSocket(1000);
        }
      }
      return closePromise;
    },
  };
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Single-consumer async queue of server events. */
class RealtimeEventQueue implements AsyncIterable<RealtimeServerEvent> {
  private readonly buffer: RealtimeServerEvent[] = [];
  private readonly waiters: Array<{
    resolve: (result: IteratorResult<RealtimeServerEvent>) => void;
    reject: (error: Error) => void;
  }> = [];
  private done = false;
  private error: Error | undefined;
  private iterating = false;

  constructor(private readonly onReturn: () => void) {}

  push(event: RealtimeServerEvent): void {
    if (this.done) return;
    const waiter = this.waiters.shift();
    if (waiter != null) {
      waiter.resolve({ value: event, done: false });
    } else {
      this.buffer.push(event);
    }
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    for (const waiter of this.waiters.splice(0))
      waiter.resolve({ value: undefined, done: true });
  }

  fail(error: Error): void {
    if (this.done) return;
    this.done = true;
    this.error = error;
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
  }

  [Symbol.asyncIterator](): AsyncIterator<RealtimeServerEvent> {
    if (this.iterating) {
      throw new Error('Realtime connection events can only be iterated once');
    }
    this.iterating = true;
    return {
      next: () => {
        const event = this.buffer.shift();
        if (event != null) {
          return Promise.resolve({ value: event, done: false });
        }
        if (this.error != null) return Promise.reject(this.error);
        if (this.done) {
          return Promise.resolve({ value: undefined, done: true });
        }
        return new Promise((resolve, reject) => {
          this.waiters.push({ resolve, reject });
        });
      },
      return: () => {
        if (!this.done) this.onReturn();
        this.end();
        this.buffer.length = 0;
        return Promise.resolve({ value: undefined, done: true });
      },
    };
  }
}
