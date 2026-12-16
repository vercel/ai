import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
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
  type Experimental_SandboxV4Process as SandboxV4Process,
  type Experimental_SandboxV4ReadFileEntry as SandboxV4ReadFileEntry,
  type Experimental_SandboxV4RunResult as SandboxV4RunResult,
} from '@ai-sdk/provider';
import { collectStreamToString } from './lib/stream-utils';

type ManagedLocalSandbox = {
  readonly env?: Readonly<Record<string, string>>;
};

/**
 * WARNING: This is not a security sandbox.
 *
 * LocalSandboxProvider only sets the working directory for shell commands.
 * Commands can still read or edit files outside `rootDirectory` through
 * absolute paths, parent-directory paths, symlinks, subprocesses, and shell
 * features. Only use this with trusted commands.
 */
export class LocalSandboxProvider implements SandboxProviderV4 {
  readonly specificationVersion = 'v4' as const;
  readonly provider = 'local.sandbox' as const;

  /**
   * Root directory used as the default working directory and the anchor for
   * relative paths in file methods.
   *
   * WARNING: This does not provide filesystem isolation.
   */
  readonly rootDirectory: string;

  private readonly sandboxes = new Map<string, ManagedLocalSandbox>();

  constructor({ rootDirectory }: { rootDirectory: string }) {
    this.rootDirectory = rootDirectory;
  }

  experimental_sandbox(): SandboxProviderV4 {
    return this;
  }

  private resolvePath(path: string): string {
    return isAbsolute(path) ? path : join(this.rootDirectory, path);
  }

  private getManagedSandbox(id: string): ManagedLocalSandbox {
    const entry = this.sandboxes.get(id);
    if (entry == null) {
      throw new Experimental_SandboxNotFoundError({ sandboxId: id });
    }
    return entry;
  }

  async doCreate(options: SandboxV4CreateOptions): Promise<{ id: string }> {
    options.abortSignal?.throwIfAborted();

    if (options.snapshotId != null) {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox snapshots',
        message: 'LocalSandboxProvider does not support snapshots.',
      });
    }

    if (options.ports != null && options.ports.length > 0) {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox ports',
        message: 'LocalSandboxProvider does not support exposing ports.',
      });
    }

    if (options.networkPolicy != null) {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox network policy',
        message: 'LocalSandboxProvider does not support network policies.',
      });
    }

    const id = randomUUID();
    this.sandboxes.set(id, {
      ...(options.env != null ? { env: { ...options.env } } : {}),
    });

    return { id };
  }

  async doGet(options: SandboxV4GetOptions): Promise<SandboxV4Info> {
    options.abortSignal?.throwIfAborted();
    this.getManagedSandbox(options.id);
    return {
      id: options.id,
      status: 'running',
    };
  }

  async doDelete(options: SandboxV4DeleteOptions): Promise<void> {
    options.abortSignal?.throwIfAborted();
    this.sandboxes.delete(options.id);
  }

  async doRun(options: SandboxV4DoRunOptions): Promise<SandboxV4RunResult> {
    const proc = await this.doSpawn({
      id: options.id,
      command: options.command,
      workingDirectory: options.workingDirectory,
      env: options.env,
      abortSignal: options.abortSignal,
      providerOptions: options.providerOptions,
      stdin: 'ignore',
    });

    const [stdout, stderr, { exitCode }] = await Promise.all([
      collectStreamToString(proc.stdout),
      collectStreamToString(proc.stderr),
      proc.exited,
    ]);

    return { exitCode, stdout, stderr };
  }

  async doSpawn(options: SandboxV4DoSpawnOptions): Promise<SandboxV4Process> {
    options.abortSignal?.throwIfAborted();
    const entry = this.getManagedSandbox(options.id);

    if (options.stdin === 'pipe') {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox writable stdin',
        message: 'LocalSandboxProvider does not support writable stdin.',
      });
    }

    const mergedEnv =
      entry.env != null || options.env != null
        ? { ...process.env, ...entry.env, ...options.env }
        : undefined;

    const child = spawn('bash', ['-c', options.command], {
      cwd:
        options.workingDirectory === undefined
          ? this.rootDirectory
          : this.resolvePath(options.workingDirectory),
      ...(mergedEnv !== undefined ? { env: mergedEnv } : {}),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdout = Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>;
    const stderr = Readable.toWeb(child.stderr) as ReadableStream<Uint8Array>;

    const abortHandler = () => {
      child.kill('SIGTERM');
    };
    if (options.abortSignal?.aborted) {
      abortHandler();
    } else {
      options.abortSignal?.addEventListener('abort', abortHandler, {
        once: true,
      });
    }

    const exited = new Promise<{ exitCode: number }>(resolve => {
      const finish = (exitCode: number) => {
        options.abortSignal?.removeEventListener('abort', abortHandler);
        resolve({ exitCode });
      };

      child.once('error', () => {
        finish(1);
      });
      child.once('exit', (code, signal) => {
        if (code != null) {
          finish(code);
        } else if (signal != null) {
          finish(128 + (typeof signal === 'number' ? signal : 1));
        } else {
          finish(1);
        }
      });
    });

    return {
      stdout,
      stderr,
      exited,
      async kill(): Promise<void> {
        options.abortSignal?.removeEventListener('abort', abortHandler);
        child.kill('SIGTERM');
      },
    };
  }

  async doReadFiles(
    options: SandboxV4DoReadFilesOptions,
  ): Promise<Array<SandboxV4ReadFileEntry>> {
    options.abortSignal?.throwIfAborted();
    this.getManagedSandbox(options.id);

    const results: Array<SandboxV4ReadFileEntry> = [];
    for (const path of options.paths) {
      options.abortSignal?.throwIfAborted();
      const resolved = this.resolvePath(path);
      try {
        await stat(resolved);
      } catch (error: any) {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
          results.push({ path, content: null });
          continue;
        }
        throw error;
      }
      const nodeStream = createReadStream(resolved, {
        signal: options.abortSignal,
      });
      results.push({
        path,
        content: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
      });
    }

    return results;
  }

  async doWriteFiles(options: SandboxV4DoWriteFilesOptions): Promise<void> {
    options.abortSignal?.throwIfAborted();
    this.getManagedSandbox(options.id);

    for (const file of options.files) {
      options.abortSignal?.throwIfAborted();
      const resolved = this.resolvePath(file.path);
      await mkdir(dirname(resolved), { recursive: true });
      const source = Readable.fromWeb(file.content as any);
      const sink = createWriteStream(resolved);
      await pipeline(source, sink as unknown as Writable, {
        signal: options.abortSignal,
      });
    }
  }
}

export function createLocalSandbox(settings: {
  rootDirectory: string;
}): LocalSandboxProvider {
  return new LocalSandboxProvider(settings);
}
