import { randomUUID } from 'node:crypto';
import {
  safeParseJSON,
  type Experimental_SandboxProcess,
  type Experimental_WritableSandboxProcess,
} from '@ai-sdk/provider-utils';

/**
 * Default base URL of the Sprites control-plane REST/WS API. Overridable via
 * the `baseUrl` setting or the `SPRITES_API_URL` environment variable.
 */
export const SPRITES_DEFAULT_BASE_URL = 'https://api.sprites.dev';

/**
 * The single internal port a Sprite's public URL
 * (`https://<name>-<suffix>.sprites.app`) proxies to. Sprites expose exactly
 * one HTTP-proxied port; the harness bridge listens here and is reached via
 * {@link SpritesNetworkSandboxSession.getPortEndpoint}.
 */
export const SPRITE_HTTP_PORT = 8080;

/** URL authentication mode for a Sprite's always-on public URL. */
export type SpriteUrlAuth = 'public' | 'sprite';

/** A Sprite as returned by the control-plane API. */
export interface SpriteResource {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  /** Public URL, e.g. `https://<name>-<suffix>.sprites.app`. */
  readonly url: string;
  readonly urlAuth?: SpriteUrlAuth;
}

/** A single outbound domain rule in a Sprite's network policy. */
export interface SpriteNetworkRule {
  readonly domain: string;
  readonly action: 'allow' | 'deny';
}

/** Names bash can assign and export; `exec` rejects any other env key. */
const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Options accepted by {@link SpritesApiClient.exec}. */
export interface SpriteExecOptions {
  /** Argument vector. `argv[0]` is the executable. */
  argv: ReadonlyArray<string>;
  /** Working directory; defaults to the Sprite's login directory when unset. */
  cwd?: string;
  /** Extra environment variables, merged over the Sprite's defaults. */
  env?: Record<string, string>;
  /** Keep standard input open and expose it on the returned process. */
  stdin?: boolean;
  abortSignal?: AbortSignal;
}

/**
 * Minimal structural view of the global `WebSocket` we rely on. We use the
 * undici `headers` constructor option (Node.js >= 22) to send the
 * `Authorization` header, which the WHATWG `WebSocket` spec does not define —
 * so this package targets the Node runtime, not spec-compliant `WebSocket`
 * environments (browsers, edge/workerd, Deno), where the option is ignored and
 * auth would silently fail. `engines.node` and {@link getWebSocketCtor} guard
 * for the global's presence; typing only the surface we use keeps it
 * dependency-free.
 */
interface NodeWebSocket {
  binaryType: string;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror:
    | ((ev: { message?: string; error?: { message?: string } }) => void)
    | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
}
type NodeWebSocketCtor = new (
  url: string,
  options?: { headers?: Record<string, string> },
) => NodeWebSocket;

function getWebSocketCtor(): NodeWebSocketCtor {
  const ctor = (globalThis as { WebSocket?: unknown }).WebSocket;
  if (ctor == null) {
    throw new Error(
      '@ai-sdk/sandbox-sprites requires a global WebSocket (Node.js >= 22).',
    );
  }
  return ctor as unknown as NodeWebSocketCtor;
}

/**
 * A control-plane response with a non-success status. `status` lets callers
 * tell rejected credentials apart from other failures.
 */
export class SpritesApiError extends Error {
  readonly status: number;

  constructor({ message, status }: { message: string; status: number }) {
    super(message);
    this.name = 'SpritesApiError';
    this.status = status;
  }
}

/**
 * A Sprite with the requested name already exists.
 * {@link SpritesApiClient.createSprite} rejects with this and leaves that
 * Sprite as it is.
 */
export class SpriteNameConflictError extends Error {
  constructor({ name, cause }: { name: string; cause: SpritesApiError }) {
    super(`A Sprite named "${name}" already exists.`, { cause });
    this.name = 'SpriteNameConflictError';
  }
}

/**
 * Build the error for a control-plane response with a non-success status,
 * including the response body when there is one.
 */
async function createSpritesApiError({
  method,
  url,
  response,
}: {
  method: string;
  url: string;
  response: Response;
}): Promise<SpritesApiError> {
  const body = await response.text().catch(() => '');
  return new SpritesApiError({
    message: `Sprites API ${method} ${url} failed: ${response.status} ${response.statusText}${
      body ? ` — ${body}` : ''
    }`,
    status: response.status,
  });
}

const WS_FRAME_STDIN = 0x00;
const WS_FRAME_STDOUT = 0x01;
const WS_FRAME_STDERR = 0x02;
const WS_FRAME_EXIT = 0x03;
const WS_FRAME_STDIN_EOF = 0x04;

/**
 * Thin client over the Sprites control-plane API. Lifecycle (create/get/
 * delete), URL auth, network policy, filesystem and process execution all go
 * through the authenticated cloud endpoint at `baseUrl`; only the bridge URL
 * (resolved separately from a Sprite's public `url`) leaves this surface.
 */
export class SpritesApiClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor({ apiKey, baseUrl }: { apiKey: string; baseUrl?: string }) {
    this.apiKey = apiKey;
    this.baseUrl = (baseUrl ?? SPRITES_DEFAULT_BASE_URL).replace(/\/+$/, '');
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return { authorization: `Bearer ${this.apiKey}`, ...extra };
  }

  private spritePath(name: string, suffix = ''): string {
    return `${this.baseUrl}/v1/sprites/${encodeURIComponent(name)}${suffix}`;
  }

  private async request(
    url: string,
    init: RequestInit & { abortSignal?: AbortSignal },
  ): Promise<Response> {
    const { abortSignal, ...rest } = init;
    const response = await fetch(url, {
      ...rest,
      headers: this.authHeaders(rest.headers as Record<string, string>),
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
    return response;
  }

  private async requestOk(
    url: string,
    init: RequestInit & { abortSignal?: AbortSignal },
  ): Promise<Response> {
    const response = await this.request(url, init);
    if (!response.ok) {
      throw await createSpritesApiError({
        method: init.method ?? 'GET',
        url,
        response,
      });
    }
    return response;
  }

  /**
   * Issue a request that returns no useful body, releasing the response stream
   * so undici keep-alive connections are not held checked-out.
   */
  private async requestVoid(
    url: string,
    init: RequestInit & { abortSignal?: AbortSignal },
  ): Promise<void> {
    const response = await this.requestOk(url, init);
    await response.body?.cancel();
  }

  async getSprite({
    name,
    abortSignal,
  }: {
    name: string;
    abortSignal?: AbortSignal;
  }): Promise<SpriteResource> {
    const response = await this.requestOk(this.spritePath(name), {
      method: 'GET',
      abortSignal,
    });
    return parseSprite(await response.text());
  }

  /**
   * Create a Sprite named `options.name`. If a Sprite with that name already
   * exists, it rejects with a {@link SpriteNameConflictError} and leaves that
   * Sprite as it is.
   */
  async createSprite(options: {
    name: string;
    waitForCapacity?: boolean;
    abortSignal?: AbortSignal;
  }): Promise<SpriteResource> {
    const url = `${this.baseUrl}/v1/sprites`;
    const response = await this.request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: options.name,
        ...(options.waitForCapacity != null
          ? { wait_for_capacity: options.waitForCapacity }
          : {}),
      }),
      abortSignal: options.abortSignal,
    });
    if (response.ok) {
      return parseSprite(await response.text());
    }
    const createError = await createSpritesApiError({
      method: 'POST',
      url,
      response,
    });
    // The platform's "name already taken" status is ambiguous (docs say 400,
    // observed live 409), so probe for the sprite on either status rather than
    // trusting a single code. It is a name conflict only if the probe actually
    // finds the Sprite; otherwise surface the original create error, not the
    // probe's, so a real 4xx/5xx failure is not swallowed by an unrelated
    // getSprite error.
    if (response.status === 400 || response.status === 409) {
      const exists = await this.getSprite({
        name: options.name,
        abortSignal: options.abortSignal,
      }).then(
        () => true,
        () => false,
      );
      if (exists) {
        throw new SpriteNameConflictError({
          name: options.name,
          cause: createError,
        });
      }
    }
    throw createError;
  }

  async deleteSprite({
    name,
    abortSignal,
  }: {
    name: string;
    abortSignal?: AbortSignal;
  }): Promise<void> {
    const url = this.spritePath(name);
    const response = await this.request(url, {
      method: 'DELETE',
      abortSignal,
    });
    // Treat a missing sprite as already deleted.
    if (!response.ok && response.status !== 404) {
      throw await createSpritesApiError({ method: 'DELETE', url, response });
    }
    await response.body?.cancel();
  }

  async setUrlAuth({
    name,
    auth,
    abortSignal,
  }: {
    name: string;
    auth: SpriteUrlAuth;
    abortSignal?: AbortSignal;
  }): Promise<void> {
    await this.requestVoid(this.spritePath(name), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url_settings: { auth } }),
      abortSignal,
    });
  }

  async setNetworkPolicy({
    name,
    rules,
    abortSignal,
  }: {
    name: string;
    rules: ReadonlyArray<SpriteNetworkRule>;
    abortSignal?: AbortSignal;
  }): Promise<void> {
    await this.requestVoid(this.spritePath(name, '/policy/network'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rules }),
      abortSignal,
    });
  }

  async readFile({
    name,
    path,
    abortSignal,
  }: {
    name: string;
    path: string;
    abortSignal?: AbortSignal;
  }): Promise<Uint8Array | null> {
    const url = this.spritePath(
      name,
      // `workingDir` is required by the fs endpoints per the platform docs;
      // paths passed here are always absolute already, so `/` is a no-op base.
      `/fs/read?path=${encodeURIComponent(path)}&workingDir=${encodeURIComponent('/')}`,
    );
    const response = await this.request(url, { method: 'GET', abortSignal });
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      throw await createSpritesApiError({ method: 'GET', url, response });
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  async writeFile({
    name,
    path,
    content,
    abortSignal,
  }: {
    name: string;
    path: string;
    content: Uint8Array;
    abortSignal?: AbortSignal;
  }): Promise<void> {
    const url = this.spritePath(
      name,
      // See the comment in readFile: `workingDir` is required by the fs
      // endpoints; paths passed here are always absolute already.
      `/fs/write?path=${encodeURIComponent(path)}&workingDir=${encodeURIComponent('/')}`,
    );
    await this.requestVoid(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream' },
      // Copy into a fresh ArrayBuffer-backed view so the body is a plain
      // BodyInit regardless of the source buffer's backing.
      body: content.slice(),
      abortSignal,
    });
  }

  /**
   * Execute a process in the Sprite over the control WebSocket. The returned
   * handle streams stdout/stderr (each binary frame is `[type][payload]`:
   * `0x01` stdout, `0x02` stderr, `0x03` exit + code byte) and exposes the
   * exit code via `wait()` (also surfaced as a JSON `{ type: 'exit' }` control
   * message). `kill()` terminates the in-Sprite session.
   *
   * With {@link SpriteExecOptions.stdin} the handle also has a writable `stdin`
   * stream, sent the same way: `0x00` carries input and `0x04` delivers EOF.
   * Without it standard input is closed.
   *
   * Environment variables ({@link SpriteExecOptions.env}) are **not** sent on
   * the WS query string. A WebSocket handshake is an HTTP GET whose full URL —
   * query included — is routinely captured in server/proxy access logs, so
   * putting secret values there would defeat the reason the SandboxSession
   * contract offers env as an option. Instead they are written to a temporary
   * file inside the Sprite and sourced by a wrapper command, keeping them off
   * the URL entirely. The no-env path is unchanged: no extra round-trip, same
   * query, same behavior as before.
   */
  async exec(
    name: string,
    options: SpriteExecOptions,
  ): Promise<
    Experimental_SandboxProcess | Experimental_WritableSandboxProcess
  > {
    options.abortSignal?.throwIfAborted();

    let argv: ReadonlyArray<string> = options.argv;
    if (options.env != null && Object.keys(options.env).length > 0) {
      for (const key of Object.keys(options.env)) {
        if (!ENV_NAME_PATTERN.test(key)) {
          throw new Error(
            `Invalid environment variable name "${key}": names must match ${ENV_NAME_PATTERN}.`,
          );
        }
      }
      // Random filename so concurrent execs never clobber each other's env.
      const envPath = `/tmp/.ai-sdk-env-${randomUUID()}`;
      await this.writeFile({
        name,
        path: envPath,
        content: encodeEnvFile(options.env),
        abortSignal: options.abortSignal,
      });
      // `set -a; . f; set +a` merges the vars into (rather than replacing) the
      // Sprite's default environment, matching the platform's live behavior.
      // `rm -f` runs *before* the payload, so even a crashing or killed
      // command leaves no secret file behind. `exec "$@"` then runs the
      // original argv verbatim — no re-quoting — preserving semantics for
      // every call path (bash -c, raw argv, interactive spawn); `$0` is a
      // label, `"$@"` is the original argv.
      argv = [
        'bash',
        '-c',
        `set -a; . '${envPath}'; set +a; rm -f '${envPath}'; exec "$@"`,
        'ai-sdk-env-wrapper',
        ...options.argv,
      ];
    }

    return this.connectExec({
      name,
      argv,
      cwd: options.cwd,
      stdin: options.stdin === true,
      abortSignal: options.abortSignal,
    });
  }

  private connectExec({
    name,
    argv,
    cwd,
    stdin,
    abortSignal,
  }: {
    name: string;
    argv: ReadonlyArray<string>;
    cwd: string | undefined;
    stdin: boolean;
    abortSignal: AbortSignal | undefined;
  }): Experimental_SandboxProcess | Experimental_WritableSandboxProcess {
    const WebSocketCtor = getWebSocketCtor();

    const query = new URLSearchParams();
    for (const arg of argv) query.append('cmd', arg);
    if (cwd != null) query.set('dir', cwd);
    if (stdin) query.set('stdin', 'true');

    const wsBase = this.baseUrl.replace(/^http(s?):\/\//, 'ws$1://');
    // The full URL carries `cmd`/`dir` (the command text, potentially
    // sensitive) in its query string; never embed it in a user-facing error.
    // (Env values are routed through a temp file, never the query; see exec.)
    const safeUrl = `${wsBase}/v1/sprites/${encodeURIComponent(name)}/exec`;

    const connection = new SpriteExecConnection({
      socket: new WebSocketCtor(`${safeUrl}?${query.toString()}`, {
        headers: this.authHeaders(),
      }),
      safeUrl,
      abortSignal,
      killSession: async sessionId => {
        const response = await this.request(
          this.spritePath(name, `/exec/${encodeURIComponent(sessionId)}/kill`),
          { method: 'POST' },
        );
        await response.body?.cancel();
      },
    });
    return connection.toProcess({ stdin });
  }
}

/**
 * One process running over the Sprites exec WebSocket. It decodes the
 * socket's frames into the process's output streams and exit code, kills the
 * in-Sprite session on `kill()` or abort, and frames what is written to
 * `stdin`.
 */
class SpriteExecConnection {
  private readonly socket: NodeWebSocket;
  /** The exec URL without its query string, safe to put in error messages. */
  private readonly safeUrl: string;
  private readonly abortSignal: AbortSignal | undefined;
  private readonly killSession: (sessionId: string) => Promise<void>;
  private readonly stdout: ReadableStream<Uint8Array>;
  private readonly stderr: ReadableStream<Uint8Array>;
  private stdoutController:
    | ReadableStreamDefaultController<Uint8Array>
    | undefined;
  private stderrController:
    | ReadableStreamDefaultController<Uint8Array>
    | undefined;
  private sessionId: string | undefined;
  private exitCode: number | undefined;
  private exitObserved = false;
  private settled = false;
  private socketError: Error | undefined;
  /**
   * Promises for in-flight control-message parses. `wait()` and `kill()`
   * drain these before reading `exitCode` or `sessionId`, so a clean exit
   * delivered only as a JSON `{type:'exit'}` frame is never lost to the
   * close-then-resolve race.
   */
  private readonly pendingParses: Array<Promise<void>> = [];
  private readonly opened: Promise<void>;
  private readonly closed: Promise<void>;
  private resolveOpened!: () => void;
  private resolveClosed!: () => void;
  private readonly onAbort = (): void => {
    void this.kill();
  };

  constructor({
    socket,
    safeUrl,
    abortSignal,
    killSession,
  }: {
    socket: NodeWebSocket;
    safeUrl: string;
    abortSignal: AbortSignal | undefined;
    killSession: (sessionId: string) => Promise<void>;
  }) {
    this.socket = socket;
    this.safeUrl = safeUrl;
    this.abortSignal = abortSignal;
    this.killSession = killSession;
    this.stdout = new ReadableStream<Uint8Array>({
      start: controller => {
        this.stdoutController = controller;
      },
      cancel: () => {
        this.stdoutController = undefined;
      },
    });
    this.stderr = new ReadableStream<Uint8Array>({
      start: controller => {
        this.stderrController = controller;
      },
      cancel: () => {
        this.stderrController = undefined;
      },
    });
    this.opened = new Promise<void>(resolve => {
      this.resolveOpened = resolve;
    });
    this.closed = new Promise<void>(resolve => {
      this.resolveClosed = resolve;
    });

    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      this.resolveOpened();
    };
    socket.onmessage = event => {
      this.handleMessage(event.data);
    };
    socket.onerror = event => {
      // Record on any error (pre- or post-open) so a mid-stream drop is not
      // mistaken for a clean finish. Query string omitted (see safeUrl).
      this.socketError ??= new Error(
        `Sprites exec WebSocket error for ${safeUrl}: ${
          event.message ?? event.error?.message ?? 'unknown error'
        }`,
      );
    };
    socket.onclose = () => {
      this.finish();
    };

    if (abortSignal != null) {
      if (abortSignal.aborted) {
        this.onAbort();
      } else {
        abortSignal.addEventListener('abort', this.onAbort);
      }
    }
  }

  /** The process handle, with a writable `stdin` only when `stdin` is set. */
  toProcess({
    stdin,
  }: {
    stdin: boolean;
  }): Experimental_SandboxProcess | Experimental_WritableSandboxProcess {
    const sandboxProcess: Experimental_SandboxProcess = {
      stdout: this.stdout,
      stderr: this.stderr,
      wait: () => this.wait(),
      kill: () => this.kill(),
    };
    if (!stdin) return sandboxProcess;
    return { ...sandboxProcess, stdin: this.createStdin() };
  }

  private handleMessage(data: unknown): void {
    if (typeof data === 'string') {
      this.pendingParses.push(this.handleControlMessage(data));
      return;
    }
    if (data instanceof ArrayBuffer && data.byteLength > 0) {
      this.handleBinaryFrame(new Uint8Array(data));
    }
  }

  private async handleControlMessage(text: string): Promise<void> {
    const result = await safeParseJSON({ text });
    if (!result.success) return;
    const message = result.value as {
      type?: string;
      [k: string]: unknown;
    };
    if (message.type === 'session_info') {
      const id = message['session_id'];
      if (typeof id === 'string') this.sessionId = id;
    } else if (message.type === 'exit') {
      const code = message['exit_code'];
      if (typeof code === 'number') {
        this.exitCode = code;
        this.exitObserved = true;
      }
    } else if (message.type === 'error') {
      // The server reports a failed exec session this way and then closes
      // normally without an exit frame. For example, Sprites keep only the
      // last 64 KiB of output for a client that attaches late, so output
      // beyond that printed before the socket attached is gone: "cannot
      // resume output at byte 0: earliest retained byte is <n>".
      const error = message['error'];
      this.socketError ??= new Error(
        `Sprites exec failed: ${
          typeof error === 'string' ? error : 'unknown error'
        } (${this.safeUrl}).`,
      );
    }
  }

  /** A binary frame is `[type][payload]`. */
  private handleBinaryFrame(bytes: Uint8Array): void {
    const payload = bytes.subarray(1);
    switch (bytes[0]) {
      case WS_FRAME_STDOUT:
        this.stdoutController?.enqueue(payload);
        break;
      case WS_FRAME_STDERR:
        this.stderrController?.enqueue(payload);
        break;
      case WS_FRAME_EXIT:
        this.exitObserved = true;
        if (payload.byteLength > 0) this.exitCode = payload[0];
        break;
    }
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.abortSignal?.removeEventListener('abort', this.onAbort);
    this.stdoutController?.close();
    this.stderrController?.close();
    this.resolveClosed();
  }

  private async wait(): Promise<{ exitCode: number }> {
    await this.closed;
    await Promise.allSettled(this.pendingParses);
    // A genuine exit (JSON `{type:'exit'}` or the `0x03` frame) wins, even if
    // an abort raced in at the same instant the process completed.
    if (this.exitObserved) {
      return { exitCode: this.exitCode ?? 0 };
    }
    if (this.abortSignal?.aborted) {
      throw (
        this.abortSignal.reason ?? new DOMException('Aborted', 'AbortError')
      );
    }
    // Closed without ever reporting an exit: a dropped/abnormal connection.
    // Surface it rather than masquerading as a successful `exitCode: 0`.
    throw (
      this.socketError ??
      new Error(
        `Sprites exec connection closed before the process reported an exit code (${this.safeUrl}).`,
      )
    );
  }

  private async kill(): Promise<void> {
    // Ensure session_info has been parsed so we know the session id.
    await Promise.allSettled(this.pendingParses);
    if (this.sessionId != null) {
      await this.killSession(this.sessionId).catch(() => {});
    }
    try {
      this.socket.close();
    } catch {
      // already closing/closed
    }
  }

  private createStdin(): WritableStream<Uint8Array> {
    // A socket throws on `send` while it is still connecting.
    const waitForSocket = () => Promise.race([this.opened, this.closed]);

    return new WritableStream<Uint8Array>({
      write: async chunk => {
        if (chunk.byteLength === 0) return;
        await waitForSocket();
        this.abortSignal?.throwIfAborted();
        if (this.settled) {
          throw (
            this.socketError ??
            new Error(
              `Sprites exec connection closed before stdin was written (${this.safeUrl}).`,
            )
          );
        }
        const frame = new Uint8Array(chunk.byteLength + 1);
        frame[0] = WS_FRAME_STDIN;
        frame.set(chunk, 1);
        this.socket.send(frame);
      },
      // EOF has nothing left to reach once the process is gone.
      close: async () => {
        await waitForSocket();
        if (!this.settled) this.socket.send(Uint8Array.of(WS_FRAME_STDIN_EOF));
      },
      abort: async () => {
        await waitForSocket();
        if (!this.settled) this.socket.send(Uint8Array.of(WS_FRAME_STDIN_EOF));
      },
    });
  }
}

/**
 * Serialize env vars into a bash-sourceable file (used with `set -a` so each
 * assignment is auto-exported). Keys are shell identifiers (checked by
 * `exec`). Values are single-quoted with the `'\''` escape so arbitrary
 * characters — spaces, `$`, quotes, newlines — are taken literally, never
 * re-interpreted by the shell.
 */
function encodeEnvFile(env: Record<string, string>): Uint8Array {
  const body = Object.entries(env)
    .map(([key, value]) => `${key}='${value.replace(/'/g, `'\\''`)}'`)
    .join('\n');
  return new TextEncoder().encode(`${body}\n`);
}

async function parseSprite(text: string): Promise<SpriteResource> {
  const parsed = await safeParseJSON({ text });
  if (!parsed.success) {
    throw new Error(`Sprites API returned a non-JSON response: ${text}`);
  }
  const record = parsed.value as {
    id?: unknown;
    name?: unknown;
    status?: unknown;
    url?: unknown;
    url_settings?: { auth?: unknown };
  };
  if (
    typeof record.id !== 'string' ||
    typeof record.name !== 'string' ||
    typeof record.url !== 'string'
  ) {
    throw new Error(`Sprites API returned an unexpected sprite shape: ${text}`);
  }
  const auth = record.url_settings?.auth;
  return {
    id: record.id,
    name: record.name,
    status: typeof record.status === 'string' ? record.status : 'unknown',
    url: record.url,
    ...(auth === 'public' || auth === 'sprite' ? { urlAuth: auth } : {}),
  };
}
