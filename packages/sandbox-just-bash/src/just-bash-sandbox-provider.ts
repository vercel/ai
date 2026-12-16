import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import {
  Experimental_SandboxNotFoundError,
  UnsupportedFunctionalityError,
  type Experimental_SandboxProviderV4 as SandboxProviderV4,
  type Experimental_SandboxV4CreateOptions as SandboxV4CreateOptions,
  type Experimental_SandboxV4DeleteOptions as SandboxV4DeleteOptions,
  type Experimental_SandboxV4DoReadFilesOptions as SandboxV4DoReadFilesOptions,
  type Experimental_SandboxV4DoRunOptions as SandboxV4DoRunOptions,
  type Experimental_SandboxV4DoSpawnOptions as SandboxV4DoSpawnOptions,
  type Experimental_SandboxV4DoWriteFilesOptions as SandboxV4DoWriteFilesOptions,
  type Experimental_SandboxV4GetOptions as SandboxV4GetOptions,
  type Experimental_SandboxV4Info as SandboxV4Info,
  type Experimental_SandboxV4ListOptions as SandboxV4ListOptions,
  type Experimental_SandboxV4Process as SandboxV4Process,
  type Experimental_SandboxV4ReadFileEntry as SandboxV4ReadFileEntry,
  type Experimental_SandboxV4RunResult as SandboxV4RunResult,
} from '@ai-sdk/provider';
import { Sandbox, type SandboxCommand } from 'just-bash';
import { ensureRealpath, type JustBashSandboxCreateParams } from './utils';

/**
 * Default settings for creating a `just-bash` sandbox provider.
 */
export type JustBashSandboxProviderSettings = JustBashSandboxCreateParams;

/**
 * Per-call provider options accepted under `providerOptions.justBash`.
 */
export type JustBashSandboxProviderOptions = JustBashSandboxCreateParams;

/**
 * `just-bash` sandbox provider implementing `Experimental_SandboxProviderV4`.
 */
export interface JustBashSandboxProvider extends SandboxProviderV4 {
  readonly provider: 'just-bash.sandbox';
  experimental_sandbox(): SandboxProviderV4;
}

type ManagedJustBashSandbox = {
  readonly sandbox: Sandbox;
  readonly env?: Readonly<Record<string, string>>;
};

/**
 * Create a `just-bash` sandbox provider instance.
 */
export function createJustBashSandbox(
  settings: JustBashSandboxProviderSettings = {},
): JustBashSandboxProvider {
  const sandboxes = new Map<string, ManagedJustBashSandbox>();

  const getManagedSandbox = (id: string): ManagedJustBashSandbox => {
    const entry = sandboxes.get(id);
    if (entry == null) {
      throw new Experimental_SandboxNotFoundError({ sandboxId: id });
    }
    return entry;
  };

  const provider: JustBashSandboxProvider = {
    specificationVersion: 'v4',
    provider: 'just-bash.sandbox',

    experimental_sandbox(): SandboxProviderV4 {
      return provider;
    },

    async doCreate(options: SandboxV4CreateOptions): Promise<{ id: string }> {
      options.abortSignal?.throwIfAborted();

      if (options.snapshotId != null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox snapshots',
          message:
            'just-bash does not support creating sandboxes from snapshots.',
        });
      }

      if (options.ports != null && options.ports.length > 0) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox ports',
          message: 'just-bash does not support exposing ports.',
        });
      }

      if (options.networkPolicy != null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox network policy',
          message: 'just-bash does not support sandbox network policies.',
        });
      }

      const callOptions = getJustBashProviderOptions(options.providerOptions);
      const createParams: JustBashSandboxCreateParams = {
        ...settings,
        ...callOptions,
      };

      const sandbox = await Sandbox.create(createParams);
      try {
        await ensureRealpath(sandbox);
        options.abortSignal?.throwIfAborted();
      } catch (error) {
        await sandbox.stop().catch(() => {});
        throw error;
      }

      const id = randomUUID();
      sandboxes.set(id, {
        sandbox,
        ...(options.env != null ? { env: { ...options.env } } : {}),
      });

      return { id };
    },

    async doGet(options: SandboxV4GetOptions): Promise<SandboxV4Info> {
      options.abortSignal?.throwIfAborted();
      getManagedSandbox(options.id);
      return {
        id: options.id,
        status: 'running',
      };
    },

    async doDelete(options: SandboxV4DeleteOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const entry = sandboxes.get(options.id);
      if (entry == null) {
        return;
      }
      sandboxes.delete(options.id);
      await entry.sandbox.stop();
    },

    async doList(options: SandboxV4ListOptions): Promise<Array<SandboxV4Info>> {
      options.abortSignal?.throwIfAborted();
      return [...sandboxes.keys()].map(id => ({
        id,
        status: 'running' as const,
      }));
    },

    async doRun(options: SandboxV4DoRunOptions): Promise<SandboxV4RunResult> {
      options.abortSignal?.throwIfAborted();
      const entry = getManagedSandbox(options.id);
      await ensureRealpath(entry.sandbox);
      options.abortSignal?.throwIfAborted();

      const mergedEnv = mergeEnv(entry.env, options.env);
      const finished = await entry.sandbox.runCommand({
        cmd: 'bash',
        args: createBashArgs(options.command, mergedEnv),
        ...(options.workingDirectory !== undefined
          ? { cwd: resolvePath(entry.sandbox, options.workingDirectory) }
          : {}),
        ...(options.abortSignal !== undefined
          ? { signal: options.abortSignal }
          : {}),
      });

      const [stdout, stderr] = await Promise.all([
        finished.stdout(),
        finished.stderr(),
      ]);

      return {
        exitCode: finished.exitCode,
        stdout,
        stderr,
      };
    },

    async doSpawn(options: SandboxV4DoSpawnOptions): Promise<SandboxV4Process> {
      options.abortSignal?.throwIfAborted();
      const entry = getManagedSandbox(options.id);

      if (options.stdin === 'pipe') {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox writable stdin',
          message: 'just-bash does not support writable stdin.',
        });
      }

      await ensureRealpath(entry.sandbox);
      options.abortSignal?.throwIfAborted();

      const mergedEnv = mergeEnv(entry.env, options.env);
      const live = await entry.sandbox.runCommand({
        cmd: 'bash',
        args: createBashArgs(options.command, mergedEnv),
        detached: true,
        ...(options.workingDirectory !== undefined
          ? { cwd: resolvePath(entry.sandbox, options.workingDirectory) }
          : {}),
        ...(options.abortSignal !== undefined
          ? { signal: options.abortSignal }
          : {}),
      });

      return createSandboxProcess(live, options.abortSignal);
    },

    async doReadFiles(
      options: SandboxV4DoReadFilesOptions,
    ): Promise<Array<SandboxV4ReadFileEntry>> {
      options.abortSignal?.throwIfAborted();
      const entry = getManagedSandbox(options.id);
      const fs = entry.sandbox.bashEnvInstance.fs;

      const results: Array<SandboxV4ReadFileEntry> = [];
      for (const path of options.paths) {
        options.abortSignal?.throwIfAborted();
        const resolved = resolvePath(entry.sandbox, path);
        try {
          const bytes = await fs.readFileBuffer(resolved);
          const view =
            bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
          results.push({ path, content: bytesToStream(view) });
        } catch (error) {
          if (isFileNotFoundError(error)) {
            results.push({ path, content: null });
          } else {
            throw error;
          }
        }
      }

      return results;
    },

    async doWriteFiles(options: SandboxV4DoWriteFilesOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const entry = getManagedSandbox(options.id);
      const fs = entry.sandbox.bashEnvInstance.fs;

      for (const file of options.files) {
        options.abortSignal?.throwIfAborted();
        const bytes = await collectStream(file.content);
        options.abortSignal?.throwIfAborted();
        const resolved = resolvePath(entry.sandbox, file.path);
        const existing = await fs.stat(resolved).catch(() => null);
        if (existing?.isDirectory) {
          throw new Error(`Cannot write ${file.path}: it is a directory.`);
        }
        await fs.writeFile(resolved, bytes);
      }
    },
  };

  return provider;
}

/**
 * Default `just-bash` sandbox provider instance.
 */
export const justBashSandbox = createJustBashSandbox();

function getJustBashProviderOptions(
  providerOptions: Record<string, unknown> | undefined,
): JustBashSandboxProviderOptions | undefined {
  const value = providerOptions?.justBash;
  if (value != null && typeof value === 'object') {
    return value;
  }
  return undefined;
}

function mergeEnv(
  baseEnv: Readonly<Record<string, string>> | undefined,
  callEnv: Readonly<Record<string, string>> | undefined,
): Record<string, string> | undefined {
  if (baseEnv == null && callEnv == null) {
    return undefined;
  }
  return {
    ...baseEnv,
    ...callEnv,
  };
}

function resolvePath(sandbox: Sandbox, path: string): string {
  return posix.isAbsolute(path)
    ? path
    : posix.join(sandbox.bashEnvInstance.getCwd(), path);
}

function createBashArgs(
  command: string,
  env: Record<string, string> | undefined,
): string[] {
  const assignments =
    env == null
      ? []
      : Object.entries(env).map(([name, value]) => `${name}=${value}`);

  if (assignments.length === 0) {
    return ['-c', command];
  }

  return [
    '-c',
    `${assignments.map(() => 'export -- "$1"; shift').join('\n')}\n${command}`,
    'bash',
    ...assignments,
  ];
}

function createSandboxProcess(
  command: SandboxCommand,
  abortSignal: AbortSignal | undefined,
): SandboxV4Process {
  const encoder = new TextEncoder();
  const controllers: {
    stdout?: ReadableStreamDefaultController<Uint8Array>;
    stderr?: ReadableStreamDefaultController<Uint8Array>;
  } = {};
  let stdoutOpen = true;
  let stderrOpen = true;

  const stdout = new ReadableStream<Uint8Array>({
    start(controller) {
      controllers.stdout = controller;
    },
    cancel() {
      stdoutOpen = false;
    },
  });

  const stderr = new ReadableStream<Uint8Array>({
    start(controller) {
      controllers.stderr = controller;
    },
    cancel() {
      stderrOpen = false;
    },
  });

  const closeStream = (stream: 'stdout' | 'stderr') => {
    if (stream === 'stdout') {
      if (!stdoutOpen) return;
      stdoutOpen = false;
      try {
        controllers.stdout?.close();
      } catch {}
    } else {
      if (!stderrOpen) return;
      stderrOpen = false;
      try {
        controllers.stderr?.close();
      } catch {}
    }
  };

  const errorStream = (stream: 'stdout' | 'stderr', error: unknown) => {
    if (stream === 'stdout') {
      if (!stdoutOpen) return;
      stdoutOpen = false;
      try {
        controllers.stdout?.error(error);
      } catch {}
    } else {
      if (!stderrOpen) return;
      stderrOpen = false;
      try {
        controllers.stderr?.error(error);
      } catch {}
    }
  };

  const onAbort = () => {
    abortSignal?.removeEventListener('abort', onAbort);
    void command.kill().catch(() => {});
  };
  if (abortSignal?.aborted) {
    onAbort();
  } else {
    abortSignal?.addEventListener('abort', onAbort, { once: true });
  }

  const drained = (async () => {
    try {
      for await (const message of command.logs()) {
        const bytes = encoder.encode(message.data);
        if (message.type === 'stdout') {
          if (stdoutOpen) {
            try {
              controllers.stdout?.enqueue(bytes);
            } catch {
              stdoutOpen = false;
            }
          }
        } else if (stderrOpen) {
          try {
            controllers.stderr?.enqueue(bytes);
          } catch {
            stderrOpen = false;
          }
        }
      }
      closeStream('stdout');
      closeStream('stderr');
    } catch (error) {
      if (abortSignal?.aborted) {
        closeStream('stdout');
        closeStream('stderr');
      } else {
        errorStream('stdout', error);
        errorStream('stderr', error);
      }
    }
  })();

  const exited: Promise<{ exitCode: number }> = (async () => {
    try {
      const finished = await command.wait();
      await drained;
      return { exitCode: finished.exitCode };
    } catch {
      await drained;
      return { exitCode: 130 };
    } finally {
      abortSignal?.removeEventListener('abort', onAbort);
    }
  })();

  return {
    stdout,
    stderr,
    exited,
    async kill(): Promise<void> {
      abortSignal?.removeEventListener('abort', onAbort);
      await command.kill().catch(() => {});
    },
  };
}

function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

async function collectStream(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function isFileNotFoundError(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'ENOENT') return true;
  const message = (error as { message?: unknown }).message;
  return (
    typeof message === 'string' &&
    /no such file|not found|ENOENT/i.test(message)
  );
}
