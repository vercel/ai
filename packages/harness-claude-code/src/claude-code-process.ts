import { shellQuote } from '@ai-sdk/harness/utils';
import type {
  Experimental_SandboxSession as SandboxSession,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import type {
  SpawnedProcess,
  SpawnOptions,
} from '@anthropic-ai/claude-agent-sdk';
import { createHash } from 'node:crypto';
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
 * Longest time without any stdout in which a process that a drive reconnects
 * to must replay what earlier drives read, in milliseconds.
 */
const REPLAY_IDLE_MS = 30_000;

/**
 * A Claude Code process that a drive left running in the sandbox, and how far
 * the drives so far read its stdout.
 */
export type RunningClaudeCodeProcess = {
  /**
   * Identifier of the process for the sandbox session's `attach()`.
   */
  processId: string;

  /**
   * Number of stdout lines that were read.
   */
  stdoutLines: number;

  /**
   * SHA-256 of these lines, which tells whether the replayed stdout is the one
   * that was read.
   */
  stdoutDigest: string;
};

/**
 * Process handle that the SDK gets, with what the drive needs to leave the
 * process running when it yields.
 */
export type ClaudeCodeProcess = SpawnedProcess & {
  /**
   * Whether `release()` took the process away from the SDK.
   */
  readonly released: boolean;

  /**
   * Takes the process away from the SDK without stopping it: the SDK gets the
   * stdout lines read so far and then sees the process end, and can no longer
   * kill it or close its stdin. Returns whether the sandbox supports it; if
   * not, nothing changes. Follow up with `leaveRunning()` or `terminate()`.
   */
  release(): boolean;

  /**
   * Returns what a later drive needs to reconnect to the released process.
   * Only complete once the SDK's stdout ended.
   */
  getRunningProcess(): RunningClaudeCodeProcess;

  /**
   * Stops following the released process, which goes on in the sandbox.
   */
  leaveRunning(): Promise<void>;

  /**
   * Kills the process, also if it is released.
   */
  terminate(): void;
};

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
   * Sandbox the binary runs in.
   */
  sandboxSession: SandboxSession;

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
   * Process that an earlier drive left running. If set, the function
   * reconnects to it instead of starting one.
   */
  running?: RunningClaudeCodeProcess;

  /**
   * Called with each started process, e.g. to kill it at once.
   */
  onSpawn?: (process: ClaudeCodeProcess) => void;

  /**
   * Maximum size in bytes of a single stdout protocol line before the process
   * is terminated. Defaults to 16 MiB.
   */
  maxStdoutLineBytes?: number;
}): (spawnOptions: SpawnOptions) => SpawnedProcess {
  const {
    sandboxSession,
    executablePath,
    workDir,
    environment,
    running,
    onSpawn,
    maxStdoutLineBytes = MAX_STDOUT_LINE_BYTES,
  } = options;
  return spawnOptions => {
    const command = [executablePath, ...spawnOptions.args]
      .map(argument => shellQuote(argument))
      .join(' ');
    const spawned = new SandboxSpawnedProcess({
      start: async () => {
        if (running == null) {
          return await sandboxSession.spawn({
            command,
            workingDirectory: workDir,
            env: getSandboxEnvironment({
              sdkEnvironment: spawnOptions.env,
              environment,
            }),
            stdin: true,
          });
        }
        const process = await sandboxSession.attach?.({
          processId: running.processId,
        });
        if (process == null) {
          throw new Error('The Claude Code process no longer exists.');
        }
        return process;
      },
      running,
      abortSignal: spawnOptions.signal,
      maxStdoutLineBytes,
    });
    onSpawn?.(spawned);
    return spawned;
  };
}

/**
 * Passes on the complete lines of Claude Code's stdout protocol, so that
 * reading can stop between two lines. Skips the lines that earlier drives
 * read, and fails on a line that is too long.
 */
class StdoutLines extends Transform {
  private readonly maxLineBytes: number;

  private readonly running: RunningClaudeCodeProcess | undefined;

  private readonly onFailure: (error: Error) => void;

  private failed = false;

  private stopped = false;

  private lineCount = 0;

  private readonly hash = createHash('sha256');

  private partialLine: Buffer[] = [];

  private partialLineBytes = 0;

  private replayTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Creates the stream, which expects the replay of the lines that earlier
   * drives read, if any.
   */
  constructor(options: {
    /**
     * Maximum bytes allowed in a single line.
     */
    maxLineBytes: number;

    /**
     * How far earlier drives read the stdout.
     */
    running?: RunningClaudeCodeProcess;

    /**
     * Called once if the stdout cannot be read on.
     */
    onFailure: (error: Error) => void;
  }) {
    super();
    this.maxLineBytes = options.maxLineBytes;
    this.running = options.running;
    this.onFailure = options.onFailure;
    this.armReplayTimer();
  }

  /**
   * Whether the lines that earlier drives read are still being replayed.
   */
  get replaying(): boolean {
    return this.lineCount < (this.running?.stdoutLines ?? 0);
  }

  /**
   * How far the stdout was read, or `undefined` before its first line.
   */
  get position(): Omit<RunningClaudeCodeProcess, 'processId'> | undefined {
    if (this.lineCount === 0) return undefined;
    return {
      stdoutLines: this.lineCount,
      stdoutDigest: this.hash.copy().digest('hex'),
    };
  }

  /**
   * Ends the stream after the complete lines it got so far.
   */
  stop(): void {
    this.stopped = true;
    this.end();
  }

  /**
   * Splits the stdout into lines.
   */
  override _transform(
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- Node.js `Transform` signature.
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: () => void,
  ): void {
    this.armReplayTimer();
    let offset = 0;
    while (!this.failed && offset < chunk.byteLength) {
      const newlineIndex = chunk.indexOf(0x0a, offset);
      const end = newlineIndex === -1 ? chunk.byteLength : newlineIndex;
      this.partialLineBytes += end - offset;
      if (this.partialLineBytes > this.maxLineBytes) {
        this.failWith(
          `Claude Code stdout line exceeded the maximum size of ${this.maxLineBytes} bytes.`,
        );
        break;
      }
      this.partialLine.push(chunk.subarray(offset, end));
      if (newlineIndex === -1) break;
      const line = Buffer.concat(this.partialLine);
      this.partialLine = [];
      this.partialLineBytes = 0;
      this.handleLine(line);
      offset = newlineIndex + 1;
    }
    callback();
  }

  /**
   * Passes on a last line without a line break, unless reading stopped: the
   * rest of that line is then still to come.
   */
  override _flush(callback: () => void): void {
    clearTimeout(this.replayTimer);
    if (!this.failed && !this.stopped && this.partialLineBytes > 0) {
      this.push(Buffer.concat(this.partialLine));
    }
    callback();
  }

  /**
   * Stops waiting for the replay.
   */
  override _destroy(
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- Node.js `Transform` signature.
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    clearTimeout(this.replayTimer);
    callback(error);
  }

  /**
   * Passes a line on, unless an earlier drive read it. The lines that were
   * read must be the ones it recorded: otherwise the sandbox did not replay the
   * whole stdout, and reading on would lose or repeat messages.
   */
  private handleLine(line: Buffer): void {
    const { running } = this;
    const wasReplaying = this.replaying;
    this.lineCount += 1;
    this.hash.update(line).update('\n');
    if (!wasReplaying) {
      this.push(Buffer.concat([line, Buffer.from('\n')]));
      return;
    }
    if (this.replaying) return;
    clearTimeout(this.replayTimer);
    if (this.position?.stdoutDigest !== running?.stdoutDigest) {
      this.failWith(
        'The replayed stdout of the Claude Code process does not match what was read before.',
      );
    }
  }

  /**
   * Restarts the time in which the replay must go on.
   */
  private armReplayTimer(): void {
    if (!this.replaying) return;
    clearTimeout(this.replayTimer);
    this.replayTimer = setTimeout(
      () =>
        this.failWith(
          'The sandbox did not replay the stdout of the Claude Code process.',
        ),
      REPLAY_IDLE_MS,
    );
    this.replayTimer.unref?.();
  }

  /**
   * Reports why the stdout cannot be read on, and ignores the rest of it.
   */
  private failWith(message: string): void {
    if (this.failed) return;
    this.failed = true;
    clearTimeout(this.replayTimer);
    this.partialLine = [];
    this.onFailure(new Error(message));
  }
}

/**
 * Node process handle over a sandbox process, in the shape the SDK expects.
 * The streams exist right away; bytes flow once the sandbox process started.
 */
class SandboxSpawnedProcess extends EventEmitter implements ClaudeCodeProcess {
  readonly stdin = new PassThrough();

  readonly stdout = new PassThrough();

  killed = false;

  exitCode: number | null = null;

  released = false;

  private process: WritableSandboxProcess | undefined;

  private source: Readable | undefined;

  private lines: StdoutLines | undefined;

  private stdinWrites: Promise<void> = Promise.resolve();

  private stderr = '';

  private readonly maxStdoutLineBytes: number;

  private readonly running: RunningClaudeCodeProcess | undefined;

  /**
   * Starts the sandbox process. The handle is usable before it started.
   */
  constructor(options: {
    /**
     * Starts the process in the sandbox.
     */
    start: () => PromiseLike<WritableSandboxProcess>;

    /**
     * How far earlier drives read the stdout of the process, if they left it
     * running.
     */
    running?: RunningClaudeCodeProcess;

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
    this.running = options.running;
    options.abortSignal?.addEventListener('abort', () => this.kill(), {
      once: true,
    });
    Promise.resolve()
      .then(() => options.start())
      .then(process => this.attach(process))
      .catch(error => this.fail(error));
  }

  /**
   * Kills the sandbox process, unless it exited already or is released.
   */
  kill(): boolean {
    if (this.killed || this.released) return true;
    this.killed = true;
    if (this.process != null && this.exitCode == null) {
      killQuietly(this.process);
    }
    return true;
  }

  /**
   * Takes the process away from the SDK, which then sees it end once it got
   * the lines read so far.
   */
  release(): boolean {
    const { process, source, lines } = this;
    if (
      this.released ||
      this.killed ||
      this.exitCode != null ||
      process?.processId == null ||
      process.detach == null ||
      source == null ||
      lines == null ||
      lines.replaying
    ) {
      return false;
    }
    this.released = true;
    source.unpipe(lines);
    lines.stop();
    void finished(lines)
      .catch(() => {})
      .then(() => {
        this.exitCode = 0;
        this.emit('exit', 0, null);
      });
    return true;
  }

  /**
   * Returns the released process and how far its stdout was read.
   */
  getRunningProcess(): RunningClaudeCodeProcess {
    const processId = this.process?.processId;
    const position = this.lines?.position;
    if (!this.released || processId == null || position == null) {
      throw new Error('The Claude Code process was not released.');
    }
    return { processId, ...position };
  }

  /**
   * Detaches from the released process once its last stdin was written. If that
   * fails, the handle follows the process until the host process ends, but it
   * no longer writes to it.
   */
  async leaveRunning(): Promise<void> {
    await this.stdinWrites;
    try {
      await this.process?.detach?.();
    } catch {
    } finally {
      this.source?.destroy();
    }
  }

  /**
   * Kills the sandbox process like `kill()`, also if it is released.
   */
  terminate(): void {
    if (!this.released) {
      this.kill();
    } else if (!this.killed && this.process != null) {
      this.killed = true;
      killQuietly(this.process);
    }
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
    this.stdin.on('data', (chunk: Buffer) => {
      this.stdinWrites = this.stdinWrites
        .then(() => writer.write(new Uint8Array(chunk)))
        .catch(() => {});
    });
    this.stdin.on('end', () => {
      if (this.released) return;
      this.stdinWrites = this.stdinWrites
        .then(() => writer.close())
        .catch(() => {});
    });

    const source = Readable.fromWeb(process.stdout as never);
    this.source = source;
    const lines = new StdoutLines({
      maxLineBytes: this.maxStdoutLineBytes,
      running: this.running,
      onFailure: error => {
        this.kill();
        source.unpipe(lines);
        source.destroy();
        this.fail(error);
      },
    });
    this.lines = lines;
    source.pipe(lines).pipe(this.stdout);
    void this.collectStderr(process.stderr);

    Promise.resolve(process.wait())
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
    if (this.exitCode != null || this.released) return;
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
    const { source, lines } = this;
    const tail = lines ?? source;
    if (tail != null) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        finished(tail).catch(() => {}),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, STDOUT_DRAIN_MS);
        }),
      ]);
      clearTimeout(timer);
      if (lines != null) {
        source?.unpipe(lines);
        lines.unpipe(this.stdout);
        lines.destroy();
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
    if (this.released) return;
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
