import { shellQuote } from '@ai-sdk/harness/utils';
import type {
  Experimental_SandboxWorkspace as SandboxWorkspace,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import type {
  SpawnedProcess,
  SpawnOptions,
} from '@anthropic-ai/claude-agent-sdk';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable, Transform } from 'node:stream';
import { finished } from 'node:stream/promises';

/**
 * Environment variables the SDK sets for its own process protocol. Only
 * these are forwarded from the SDK's environment, so that no host variable
 * reaches the sandbox.
 */
const FORWARDED_SDK_ENVIRONMENT_PREFIXES = [
  'CLAUDE_CODE_',
  'CLAUDE_AGENT_SDK_',
];

/**
 * SDK environment variables that carry credentials and are never forwarded.
 */
const BLOCKED_SDK_ENVIRONMENT_VARIABLES = new Set([
  'CLAUDE_CODE_OAUTH_JSON',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
]);

/**
 * Maximum number of stderr characters kept for error messages.
 */
const MAX_STDERR_LENGTH = 8192;

/**
 * Maximum total stderr bytes consumed before stopping stderr collection.
 */
const MAX_STDERR_TOTAL_BYTES = 16 * 1024 * 1024;

/**
 * Maximum size in bytes of a single NDJSON line read from Claude Code's stdout
 * protocol stream before the process is killed.
 */
const MAX_STDOUT_LINE_BYTES = 16 * 1024 * 1024;

/**
 * Longest time the handle waits for the rest of the stdout of a process that
 * exited, like the SDK's own spawn waits for stderr. The sandbox can report
 * the exit before it delivered the last bytes, which carry the final
 * messages.
 */
const STDOUT_DRAIN_MS = 1000;

/**
 * Returns the environment of the `claude` process in the sandbox: the SDK's
 * own protocol variables, then the adapter's environment, which wins.
 */
export function getSandboxEnvironment(options: {
  /**
   * Environment the SDK wants the process to have.
   */
  sdkEnvironment: Readonly<Record<string, string | undefined>>;

  /**
   * Environment of the adapter, e.g. the API base URL and placeholder keys.
   */
  environment: Readonly<Record<string, string>>;
}): Record<string, string> {
  const forwarded: Record<string, string> = Object.create(null);
  for (const [name, value] of Object.entries(options.sdkEnvironment)) {
    if (
      value != null &&
      !BLOCKED_SDK_ENVIRONMENT_VARIABLES.has(name) &&
      FORWARDED_SDK_ENVIRONMENT_PREFIXES.some(prefix => name.startsWith(prefix))
    ) {
      forwarded[name] = value;
    }
  }
  return { ...forwarded, ...options.environment };
}

/**
 * Creates the function the Claude Agent SDK uses to start Claude Code, which
 * runs the `claude` binary in the sandbox instead of on the host.
 */
export function createSandboxSpawn(options: {
  /**
   * Sandbox workspace the binary runs in.
   */
  workspace: SandboxWorkspace;

  /**
   * Absolute path of the `claude` binary in the sandbox.
   */
  executablePath: string;

  /**
   * Working directory of the process.
   */
  workDir: string;

  /**
   * Environment of the adapter, e.g. the API base URL and placeholder keys.
   */
  environment: Readonly<Record<string, string>>;

  /**
   * Called with each started process, e.g. to kill it at once.
   */
  onSpawn?: (process: SpawnedProcess) => void;

  /**
   * Maximum size in bytes of a single stdout protocol line before the process
   * is terminated. Defaults to 16 MiB.
   */
  maxStdoutLineBytes?: number;
}): (spawnOptions: SpawnOptions) => SpawnedProcess {
  const {
    workspace,
    executablePath,
    workDir,
    environment,
    onSpawn,
    maxStdoutLineBytes = MAX_STDOUT_LINE_BYTES,
  } = options;
  return spawnOptions => {
    const command = [executablePath, ...spawnOptions.args]
      .map(argument => shellQuote(argument))
      .join(' ');
    const spawned = new SandboxSpawnedProcess({
      start: () =>
        workspace.spawn({
          command,
          workingDirectory: workDir,
          env: getSandboxEnvironment({
            sdkEnvironment: spawnOptions.env,
            environment,
          }),
          stdin: 'pipe',
        }),
      abortSignal: spawnOptions.signal,
      maxStdoutLineBytes,
    });
    onSpawn?.(spawned);
    return spawned;
  };
}

/**
 * Node process handle over a sandbox process, in the shape the SDK expects.
 * The streams exist right away; bytes flow once the sandbox process started.
 */
class SandboxSpawnedProcess extends EventEmitter implements SpawnedProcess {
  readonly stdin = new PassThrough();

  readonly stdout = new PassThrough();

  killed = false;

  exitCode: number | null = null;

  private process: WritableSandboxProcess | undefined;

  private source: Readable | undefined;

  private lineGuard: Transform | undefined;

  private stderr = '';

  private readonly maxStdoutLineBytes: number;

  /**
   * Starts the sandbox process. The handle is usable before it started.
   */
  constructor(options: {
    /**
     * Starts the process in the sandbox.
     */
    start: () => PromiseLike<WritableSandboxProcess>;

    /**
     * Kills the process when aborted.
     */
    abortSignal?: AbortSignal;

    /**
     * Maximum bytes allowed in a single stdout NDJSON line.
     */
    maxStdoutLineBytes: number;
  }) {
    super();
    this.maxStdoutLineBytes = options.maxStdoutLineBytes;
    options.abortSignal?.addEventListener('abort', () => this.kill(), {
      once: true,
    });
    Promise.resolve()
      .then(() => options.start())
      .then(process => this.attach(process))
      .catch(error => this.fail(error));
  }

  /**
   * Kills the sandbox process, unless it exited already.
   */
  kill(): boolean {
    if (this.killed) return true;
    this.killed = true;
    if (this.process != null && this.exitCode == null) {
      killQuietly(this.process);
    }
    return true;
  }

  /**
   * Connects the handle's streams to the started sandbox process.
   */
  private attach(process: WritableSandboxProcess): void {
    this.process = process;
    if (this.killed) {
      killQuietly(process);
    }

    const writer = process.stdin.getWriter();
    let writes = Promise.resolve();
    this.stdin.on('data', (chunk: Buffer) => {
      writes = writes
        .then(() => writer.write(new Uint8Array(chunk)))
        .catch(() => {});
    });
    this.stdin.on('end', () => {
      writes = writes.then(() => writer.close()).catch(() => {});
    });

    const source = Readable.fromWeb(process.stdout as never);
    this.source = source;
    let currentLineBytes = 0;
    const maxLineBytes = this.maxStdoutLineBytes;
    const lineGuard = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        let offset = 0;
        while (offset < chunk.byteLength) {
          const newlineIndex = chunk.indexOf(0x0a, offset);
          if (newlineIndex === -1) {
            currentLineBytes += chunk.byteLength - offset;
            if (currentLineBytes > maxLineBytes) {
              this.kill();
              source.unpipe(lineGuard);
              source.destroy();
              const error = new Error(
                `Claude Code stdout line exceeded the maximum size of ${maxLineBytes} bytes.`,
              );
              this.fail(error);
              callback();
              return;
            }
            break;
          }
          currentLineBytes += newlineIndex - offset;
          if (currentLineBytes > maxLineBytes) {
            this.kill();
            source.unpipe(lineGuard);
            source.destroy();
            const error = new Error(
              `Claude Code stdout line exceeded the maximum size of ${maxLineBytes} bytes.`,
            );
            this.fail(error);
            callback();
            return;
          }
          currentLineBytes = 0;
          offset = newlineIndex + 1;
        }
        callback(null, chunk);
      },
    });
    this.lineGuard = lineGuard;
    source.pipe(lineGuard).pipe(this.stdout);
    void this.collectStderr(process.stderr);

    Promise.resolve(process.exited)
      .then(({ exitCode }) => this.exit(exitCode))
      .catch(error => this.fail(error));
  }

  /**
   * Keeps the end of the process's stderr for error messages.
   */
  private async collectStderr(stream: ReadableStream<Uint8Array>) {
    const decoder = new TextDecoder();
    const reader = stream.getReader();
    let totalBytes = 0;
    try {
      while (true) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        if (chunk == null) continue;
        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_STDERR_TOTAL_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
        this.stderr =
          `${this.stderr}${decoder.decode(chunk, { stream: true })}`.slice(
            -MAX_STDERR_LENGTH,
          );
      }
    } catch {
    } finally {
      reader.releaseLock();
    }
  }

  /**
   * Ends the handle once the process exited and its stdout was delivered.
   */
  private exit(exitCode: number): void {
    if (this.exitCode != null) return;
    this.exitCode = exitCode;
    void this.drainStdout().then(() => {
      if (exitCode !== 0 && !this.killed && this.stderr.length > 0) {
        this.emit(
          'error',
          new Error(
            `Claude Code exited with code ${exitCode}: ${this.stderr.trim()}`,
          ),
        );
      }
      this.emit('exit', exitCode, null);
    });
  }

  /**
   * Waits for the rest of the stdout of a process that exited, then ends the
   * handle's stdout.
   */
  private async drainStdout(): Promise<void> {
    const { source, lineGuard } = this;
    const tail = lineGuard ?? source;
    if (tail != null) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        finished(tail).catch(() => {}),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, STDOUT_DRAIN_MS);
        }),
      ]);
      clearTimeout(timer);
      if (lineGuard != null) {
        source?.unpipe(lineGuard);
        lineGuard.unpipe(this.stdout);
        lineGuard.destroy();
      } else {
        source?.unpipe(this.stdout);
      }
      source?.destroy();
    }
    if (!this.stdout.writableEnded) this.stdout.end();
  }

  /**
   * Reports a failed start or wait and ends the handle.
   */
  private fail(error: unknown): void {
    this.emit(
      'error',
      error instanceof Error ? error : new Error(String(error)),
    );
    this.exit(1);
  }
}

/**
 * Kills a sandbox process that may have exited already, in which case the
 * sandbox rejects the kill.
 */
function killQuietly(process: WritableSandboxProcess): void {
  Promise.resolve()
    .then(() => process.kill())
    .catch(() => {});
}
