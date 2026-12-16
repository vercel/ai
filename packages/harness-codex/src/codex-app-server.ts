import {
  isRecord,
  secureJsonParse,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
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
 * Maximum total UTF-8 bytes allowed to queue behind a stalled stdin pipe.
 */
const MAX_QUEUED_WRITE_BYTES = 16 * 1024 * 1024;

/**
 * Maximum number of concurrent incoming JSON-RPC requests answered at once.
 */
const MAX_INFLIGHT_REQUESTS = 256;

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
  ) => void;

  private readonly onRequest: (
    request: CodexAppServerRequest,
  ) => Promise<unknown>;

  private nextId = 1;

  private writes: Promise<void> = Promise.resolve();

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
  private readonly maxQueuedWriteBytes: number;
  private readonly maxInflightRequests: number;
  private queuedWriteBytes = 0;
  private inflightRequests = 0;

  /**
   * Creates a client bound to a spawned Codex app-server process.
   */
  private constructor(options: {
    process: WritableSandboxProcess;
    onNotification: (notification: CodexAppServerNotification) => void;
    onRequest: (request: CodexAppServerRequest) => Promise<unknown>;
    maxQueuedWriteBytes?: number;
    maxInflightRequests?: number;
  }) {
    this.process = options.process;
    this.writer = options.process.stdin.getWriter();
    this.onNotification = options.onNotification;
    this.onRequest = options.onRequest;
    this.maxQueuedWriteBytes =
      options.maxQueuedWriteBytes ?? MAX_QUEUED_WRITE_BYTES;
    this.maxInflightRequests =
      options.maxInflightRequests ?? MAX_INFLIGHT_REQUESTS;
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
     * Sandbox workspace that runs the app-server.
     */
    workspace: Pick<SandboxWorkspace, 'spawn'>;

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
     * Receives the app-server's notifications in order.
     */
    onNotification: (notification: CodexAppServerNotification) => void;

    /**
     * Answers the app-server's requests. A rejection becomes a JSON-RPC
     * error response.
     */
    onRequest: (request: CodexAppServerRequest) => Promise<unknown>;

    /**
     * Maximum queued write bytes before failing the connection. Defaults to 16 MiB.
     */
    maxQueuedWriteBytes?: number;

    /**
     * Maximum concurrent incoming requests before failing the connection. Defaults to 256.
     */
    maxInflightRequests?: number;
  }): Promise<CodexAppServer> {
    const process = await options.workspace.spawn({
      command: options.command,
      workingDirectory: options.workingDirectory,
      env: options.env,
      stdin: 'pipe',
    });
    const server = new CodexAppServer({
      process,
      onNotification: options.onNotification,
      onRequest: options.onRequest,
      maxQueuedWriteBytes: options.maxQueuedWriteBytes,
      maxInflightRequests: options.maxInflightRequests,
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
   * Writes a message as one line, in order. A failed write fails the
   * connection.
   */
  private write(message: Record<string, unknown>): void {
    if (this.failure != null) return;
    const chunk = this.encoder.encode(`${JSON.stringify(message)}\n`);
    if (this.queuedWriteBytes + chunk.byteLength > this.maxQueuedWriteBytes) {
      this.fail(
        new Error(
          `Codex app-server write queue exceeded ${this.maxQueuedWriteBytes} bytes.`,
        ),
      );
      return;
    }
    this.queuedWriteBytes += chunk.byteLength;
    this.writes = this.writes
      .then(async () => {
        try {
          if (this.failure != null) return;
          await this.writer.write(chunk);
        } finally {
          this.queuedWriteBytes = Math.max(
            0,
            this.queuedWriteBytes - chunk.byteLength,
          );
        }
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
        if (this.inflightRequests >= this.maxInflightRequests) {
          this.fail(
            new Error(
              `Codex app-server exceeded ${this.maxInflightRequests} concurrent incoming requests.`,
            ),
          );
          return;
        }
        this.inflightRequests += 1;
        void this.answer({ id, method, params });
      } else {
        this.onNotification({ method, params });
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
    } finally {
      this.inflightRequests = Math.max(0, this.inflightRequests - 1);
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
