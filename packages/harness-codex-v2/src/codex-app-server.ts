import {
  isRecord,
  secureJsonParse,
  type Experimental_SandboxSession as SandboxSession,
  type Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';

/**
 * Longest line the app-server may write to stdout, in characters. A longer
 * line fails the connection instead of growing the buffer without bound.
 */
const MAX_LINE_LENGTH = 16 * 1024 * 1024;

/**
 * Number of trailing stderr characters kept for error messages.
 */
const MAX_STDERR_LENGTH = 8192;

/**
 * Bytes of encoded messages that may queue behind the message whose write is
 * still running. A process that stops reading its stdin makes every later
 * write wait, so this queue is what the host retains for a connection beyond
 * the message in flight. A message that is larger than this budget on its own,
 * such as a prompt with inline images or a tool result with an image, passes
 * while the bytes queued behind the message in flight stay within the budget,
 * so the queue holds at most this budget plus one such message. A reply can
 * exceed this budget even though the line limit that bounds its request counts
 * characters and not bytes: an echoed multibyte method of 16M characters
 * encodes to about 48M bytes, and one such reply passes. A session whose
 * process reads its stdin queues a couple of messages, and the connection
 * fails beyond this limit.
 */
const MAX_QUEUED_WRITE_BYTES = 32 * 1024 * 1024;

/**
 * Messages whose writes have not settled, including the one in flight, that a
 * connection may hold. A queued message also retains its encoded buffer, its
 * promise links, and its closure, so this count bounds that memory for replies
 * that are small, which the byte limit alone would leave effectively
 * unbounded.
 */
const MAX_QUEUED_WRITES = 256;

/**
 * App-server requests that may wait for their answer at once. Handlers run
 * without being awaited, so this bounds the work and the request parameters
 * the host retains for one connection. A turn sends a handful of requests,
 * approvals and tool calls, far fewer than this limit.
 */
const MAX_OUTSTANDING_REQUESTS = 64;

/**
 * Characters of JSON text of the app-server requests that may wait for their
 * answer at once, so that their parameters cannot grow to the request limit
 * times the longest line. A request passes when nothing else waits for an
 * answer, and the requests that wait together stay within this budget. Approvals
 * and tool calls of one model step are small and far below it.
 */
const MAX_OUTSTANDING_REQUEST_CHARS = 32 * 1024 * 1024;

/**
 * Notifications that may wait for their handler at once, including the one
 * whose handler runs. The drive hands each
 * notification to a queue that processes it in order and waits on durable log
 * writes at item and step boundaries, so a process that writes notifications
 * faster than those writes settle retains each payload in the host. A long
 * streamed answer sends one delta per model chunk, a few thousand at most,
 * while a stalled write lasts; the drive only waits on storage at boundaries,
 * so a healthy session keeps a handful queued. This limit leaves more than
 * enough room for a slow write and fails the connection beyond it.
 */
const MAX_PENDING_NOTIFICATIONS = 10_000;

/**
 * Characters of JSON text of the notifications that may wait behind the
 * notification whose handler is still running. The handler in progress is not
 * counted, and a single notification can be larger than this budget on its
 * own, as when a completed command reports its full output, so one such
 * notification passes while the queue behind the front stays within the
 * budget. The queue behind the front therefore holds at most this budget plus
 * one such notification. The parsed parameters can take several times the
 * heap of their text for heavily punctuated payloads, which the limits leave
 * room for; a few thousand streamed deltas of a few hundred characters stay
 * far below this budget.
 */
const MAX_QUEUED_NOTIFICATION_CHARS = 8 * 1024 * 1024;

/**
 * JSON-RPC error code for a server request that the client failed to handle.
 */
const INTERNAL_ERROR_CODE = -32603;

/**
 * Notification sent by the Codex app-server.
 */
export type CodexAppServerNotification = {
  /**
   * Method of the notification, e.g. `item/started`.
   */
  method: string;

  /**
   * Parameters of the notification, not yet validated.
   */
  params: unknown;
};

/**
 * Request sent by the Codex app-server, which the client answers, e.g. an
 * approval request or a dynamic tool call.
 */
export type CodexAppServerRequest = CodexAppServerNotification & {
  /**
   * JSON-RPC ID of the request.
   */
  id: number | string;
};

/**
 * Error response of the Codex app-server to a client request.
 */
export class CodexAppServerRequestError extends Error {
  /**
   * Method of the failed request.
   */
  readonly method: string;

  /**
   * JSON-RPC error code.
   */
  readonly code: number;

  /**
   * Creates the error of a failed request.
   */
  constructor(options: {
    /**
     * Method of the failed request.
     */
    method: string;

    /**
     * JSON-RPC error code.
     */
    code: number;

    /**
     * Error message of the app-server.
     */
    message: string;
  }) {
    super(`Codex app-server ${options.method} failed: ${options.message}`);
    this.name = 'CodexAppServerRequestError';
    this.method = options.method;
    this.code = options.code;
  }
}

/**
 * JSON-RPC connection to a `codex app-server --stdio` process in the sandbox,
 * one JSON message per line. Everything the process writes is untrusted: the
 * connection fails on malformed messages and oversized lines, and pending
 * requests reject once the process ends.
 */
export class CodexAppServer {
  private readonly process: WritableSandboxProcess;

  private readonly writer: WritableStreamDefaultWriter<Uint8Array>;

  private readonly encoder = new TextEncoder();

  private readonly pending = new Map<
    number,
    {
      method: string;
      resolve: (value: unknown) => void;
      reject: (error: unknown) => void;
    }
  >();

  private readonly onNotification: (
    notification: CodexAppServerNotification,
  ) => void | Promise<void>;

  private readonly onRequest: (
    request: CodexAppServerRequest,
  ) => Promise<unknown>;

  private nextId = 1;

  private writes: Promise<void> = Promise.resolve();

  /**
   * Bytes of the encoded messages whose writes have not settled, including the
   * one in flight.
   */
  private queuedWriteBytes = 0;

  /**
   * Messages whose writes have not settled, oldest first.
   */
  private queuedWrites: Array<{ size: number; oversized: boolean }> = [];

  /**
   * Requests whose handler has not settled yet.
   */
  private outstandingRequests = 0;

  /**
   * Text length of the requests whose handler has not settled yet.
   */
  private outstandingRequestLength = 0;

  /**
   * Notifications that were passed on and whose handler has not settled yet,
   * oldest first.
   */
  private pendingNotifications: Array<{ length: number; oversized: boolean }> =
    [];

  /**
   * Text length of all notifications whose handler has not settled yet.
   */
  private pendingNotificationLength = 0;

  private stderr = '';

  private failure: Error | undefined;

  private resolveClosed: (error: Error) => void = () => {};

  /**
   * Resolves with the reason once the connection ended: the process exited,
   * the connection failed, or it was closed.
   */
  readonly closed: Promise<Error>;

  /**
   * Wraps a spawned app-server process and starts reading its output.
   */
  private constructor(options: {
    process: WritableSandboxProcess;
    onNotification: (
      notification: CodexAppServerNotification,
    ) => void | Promise<void>;
    onRequest: (request: CodexAppServerRequest) => Promise<unknown>;
  }) {
    this.process = options.process;
    this.writer = options.process.stdin.getWriter();
    this.onNotification = options.onNotification;
    this.onRequest = options.onRequest;
    this.closed = new Promise(resolve => {
      this.resolveClosed = resolve;
    });
    void this.readStdout();
    void this.readStderr();
  }

  /**
   * Starts the app-server in the sandbox and completes the protocol
   * handshake.
   */
  static async start(options: {
    /**
     * Sandbox session that runs the app-server.
     */
    sandboxSession: Pick<SandboxSession, 'spawn'>;

    /**
     * Shell command that starts `codex app-server --stdio`.
     */
    command: string;

    /**
     * Working directory of the process.
     */
    workingDirectory: string;

    /**
     * Environment variables of the process.
     */
    env: Record<string, string>;

    /**
     * Name and version reported to the app-server.
     */
    clientInfo: { name: string; version: string };

    /**
     * Receives the app-server's notifications in order. The connection counts
     * a notification as waiting until the returned promise settles, which must
     * happen in the order the notifications arrive, as a queue settles them,
     * and fails when too many of them wait at once. Returning nothing drops
     * the notification, which is not counted.
     */
    onNotification: (
      notification: CodexAppServerNotification,
    ) => void | Promise<void>;

    /**
     * Answers the app-server's requests. A rejection becomes a JSON-RPC
     * error response.
     */
    onRequest: (request: CodexAppServerRequest) => Promise<unknown>;
  }): Promise<CodexAppServer> {
    const process = await options.sandboxSession.spawn({
      command: options.command,
      workingDirectory: options.workingDirectory,
      env: options.env,
      stdin: true,
    });
    const server = new CodexAppServer({
      process,
      onNotification: options.onNotification,
      onRequest: options.onRequest,
    });
    try {
      await server.request({
        method: 'initialize',
        params: {
          clientInfo: options.clientInfo,
          capabilities: { experimentalApi: true },
        },
      });
      server.notify({ method: 'initialized' });
    } catch (error) {
      await server.close();
      throw error;
    }
    return server;
  }

  /**
   * Sends a request and resolves with its result.
   */
  request(options: { method: string; params?: unknown }): Promise<unknown> {
    if (this.failure != null) return Promise.reject(this.failure);
    const id = this.nextId++;
    const response = new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { method: options.method, resolve, reject });
    });
    this.write({ id, method: options.method, params: options.params });
    return response;
  }

  /**
   * Sends a notification.
   */
  notify(options: { method: string; params?: unknown }): void {
    this.write({ method: options.method, params: options.params });
  }

  /**
   * Ends the connection and kills the process. Pending requests reject.
   */
  async close(): Promise<void> {
    this.fail(new Error('Codex app-server connection closed.'));
    await this.writes;
  }

  /**
   * Writes a message as one line, in order. A failed write, or a queue that
   * a process which stopped reading grew beyond its limits, fails the
   * connection.
   */
  private write(message: Record<string, unknown>): void {
    if (this.failure != null) return;
    const chunk = this.encoder.encode(`${JSON.stringify(message)}\n`);
    // The message whose write is still running is not part of the queue behind
    // it, and one message behind it may exceed the budget on its own, as when a
    // prompt or a tool result carries inline images. That message is exempt from
    // the budget, so the queue behind the message in flight holds at most the
    // budget plus one such message, and no message is rejected for its own size
    // alone.
    const front = this.queuedWrites[0]?.size ?? 0;
    let exempt = 0;
    for (let index = 1; index < this.queuedWrites.length; index++) {
      const queued = this.queuedWrites[index]!;
      if (queued.oversized) {
        exempt = queued.size;
        break;
      }
    }
    const queuedBehind = this.queuedWriteBytes - front - exempt;
    const oversized = chunk.byteLength > MAX_QUEUED_WRITE_BYTES;
    const exceedsQueue = oversized
      ? exempt > 0 || queuedBehind > MAX_QUEUED_WRITE_BYTES
      : queuedBehind + chunk.byteLength > MAX_QUEUED_WRITE_BYTES;
    if (this.queuedWrites.length >= MAX_QUEUED_WRITES || exceedsQueue) {
      this.fail(new Error('Codex app-server stopped reading its stdin.'));
      return;
    }
    this.queuedWrites.push({ size: chunk.byteLength, oversized });
    this.queuedWriteBytes += chunk.byteLength;
    this.writes = this.writes
      .then(() => {
        const written = this.writer.write(chunk);
        const release = () => {
          this.queuedWrites.shift();
          this.queuedWriteBytes -= chunk.byteLength;
        };
        // Release the queued bytes once the write settles, without adding a
        // step to the ordered chain.
        void written.then(release, release);
        return written;
      })
      .catch(error => this.fail(toError(error)));
  }

  /**
   * Reads the messages of the app-server, one per line, until its stdout
   * ends.
   */
  private async readStdout(): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of this.process.stdout) {
        if (this.failure != null) return;
        buffer += decoder.decode(chunk, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline !== -1) {
          // A chunk can carry a whole oversized line, so the line is measured
          // before it is split off, not only the partial line that remains.
          if (newline > MAX_LINE_LENGTH) {
            throw new Error('Codex app-server wrote an oversized message.');
          }
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (line.length > 0) this.receive(line);
          if (this.failure != null) return;
          newline = buffer.indexOf('\n');
        }
        if (buffer.length > MAX_LINE_LENGTH) {
          throw new Error('Codex app-server wrote an oversized message.');
        }
      }
      this.fail(this.exitError());
    } catch (error) {
      this.fail(toError(error));
    }
  }

  /**
   * Keeps the tail of the app-server's stderr for error messages.
   */
  private async readStderr(): Promise<void> {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of this.process.stderr) {
        this.stderr = (
          this.stderr + decoder.decode(chunk, { stream: true })
        ).slice(-MAX_STDERR_LENGTH);
      }
    } catch {}
  }

  /**
   * Dispatches one message: a request, a notification, or the response to a
   * pending request.
   */
  private receive(line: string): void {
    let message: unknown;
    try {
      message = secureJsonParse(line);
    } catch {
      this.fail(new Error('Codex app-server wrote an invalid message.'));
      return;
    }
    if (!isRecord(message)) {
      this.fail(new Error('Codex app-server wrote an invalid message.'));
      return;
    }
    const { id, method, params } = message;
    if (typeof method === 'string') {
      if (typeof id === 'number' || typeof id === 'string') {
        if (
          this.outstandingRequests >= MAX_OUTSTANDING_REQUESTS ||
          (this.outstandingRequestLength > 0 &&
            this.outstandingRequestLength + line.length >
              MAX_OUTSTANDING_REQUEST_CHARS)
        ) {
          this.fail(
            new Error('Codex app-server sent too many requests at once.'),
          );
          return;
        }
        this.outstandingRequests += 1;
        this.outstandingRequestLength += line.length;
        void this.answer({ id, method, params }).finally(() => {
          this.outstandingRequests -= 1;
          this.outstandingRequestLength -= line.length;
        });
      } else {
        this.dispatchNotification({
          notification: { method, params },
          length: line.length,
        });
      }
      return;
    }
    const pending = typeof id === 'number' ? this.pending.get(id) : undefined;
    if (pending == null) return;
    this.pending.delete(id as number);
    const error = message.error;
    if (isRecord(error)) {
      pending.reject(
        new CodexAppServerRequestError({
          method: pending.method,
          code: typeof error.code === 'number' ? error.code : 0,
          message:
            typeof error.message === 'string' ? error.message : 'unknown error',
        }),
      );
      return;
    }
    pending.resolve(message.result);
  }

  /**
   * Passes a notification on and counts it until its handler settles. Too many
   * waiting notifications fail the connection, so that a process which writes
   * them faster than their handlers settle retains a bounded queue.
   */
  private dispatchNotification(options: {
    notification: CodexAppServerNotification;
    length: number;
  }): void {
    const { notification, length } = options;
    // A notification that the handler drops does not wait, so it neither
    // counts nor counts toward the limits, which is why the handler runs first.
    const pending = this.onNotification(notification);
    if (pending == null) return;
    // The notification whose handler is still running is not part of the queue
    // behind it, and one notification behind it may exceed the budget on its
    // own, as when a completed command reports its full output. That one is
    // exempt, so the queue behind the front holds at most the budget plus one
    // such notification, and no notification is rejected for its own length
    // alone. A notification that trips a limit is already queued, and the
    // failure ends the connection with it.
    const front = this.pendingNotifications[0]?.length ?? 0;
    let exempt = 0;
    for (let index = 1; index < this.pendingNotifications.length; index++) {
      const queued = this.pendingNotifications[index]!;
      if (queued.oversized) {
        exempt = queued.length;
        break;
      }
    }
    const queuedBehind = this.pendingNotificationLength - front - exempt;
    const oversized = length > MAX_QUEUED_NOTIFICATION_CHARS;
    const exceedsQueue = oversized
      ? exempt > 0 || queuedBehind > MAX_QUEUED_NOTIFICATION_CHARS
      : queuedBehind + length > MAX_QUEUED_NOTIFICATION_CHARS;
    if (
      this.pendingNotifications.length >= MAX_PENDING_NOTIFICATIONS ||
      exceedsQueue
    ) {
      this.fail(
        new Error('Codex app-server sent too many notifications at once.'),
      );
      return;
    }
    this.pendingNotifications.push({ length, oversized });
    this.pendingNotificationLength += length;
    const settle = () => {
      this.pendingNotifications.shift();
      this.pendingNotificationLength -= length;
    };
    // A handler that rejects ends the connection, as its settlement releases
    // the slot either way.
    void Promise.resolve(pending)
      .catch(error => this.fail(toError(error)))
      .then(settle);
  }

  /**
   * Answers a request of the app-server with the handler's result, or with a
   * JSON-RPC error when the handler rejects.
   */
  private async answer(request: CodexAppServerRequest): Promise<void> {
    try {
      const result = await this.onRequest(request);
      this.write({ id: request.id, result });
    } catch (error) {
      this.write({
        id: request.id,
        error: { code: INTERNAL_ERROR_CODE, message: toError(error).message },
      });
    }
  }

  /**
   * Error of an ended process, with the tail of its stderr.
   */
  private exitError(): Error {
    const detail = this.stderr.trim();
    return new Error(
      detail.length > 0
        ? `Codex app-server exited: ${detail}`
        : 'Codex app-server exited.',
    );
  }

  /**
   * Ends the connection with an error: pending requests reject, later writes
   * are dropped, and the process is killed, so that it cannot keep working
   * on its own. The kill does not wait for queued writes, which a process
   * that stopped reading would block forever.
   */
  private fail(reason: Error): void {
    if (this.failure != null) return;
    this.failure = reason;
    for (const pending of this.pending.values()) pending.reject(reason);
    this.pending.clear();
    this.resolveClosed(reason);
    this.writer.abort(reason).catch(() => {});
    this.writes = Promise.resolve()
      .then(() => this.process.kill())
      .catch(() => {});
  }
}

/**
 * Converts a thrown value to an error.
 */
function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
