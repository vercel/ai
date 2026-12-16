import { posix } from 'node:path';
import {
  extractLines,
  type Experimental_Sandbox as Sandbox,
  type Experimental_SandboxProcess as SandboxProcess,
  type Experimental_SandboxReadBinaryFileOptions as SandboxReadBinaryFileOptions,
  type Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  type Experimental_SandboxSpawnOptionsWithoutStdin as SandboxSpawnOptionsWithoutStdin,
  type Experimental_SandboxSpawnOptionsWithStdin as SandboxSpawnOptionsWithStdin,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
  type Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import { runBoundedSandboxCommand } from '../../../utils/run-sandbox-command';

const DEFAULT_MAX_RUN_OUTPUT_LENGTH = 8 * 1024 * 1024;
const DEFAULT_MAX_READ_BYTES = 10 * 1024 * 1024;

/**
 * Resource bounds enforced by `createScopedSandboxSession` and
 * `createScopedSandboxWorkspace` on sandbox-to-host I/O operations.
 */
export type ScopedSandboxSessionLimits = {
  /**
   * Maximum UTF-16 output length per stream for `run()`.
   * Defaults to 8 MiB.
   */
  readonly maxRunOutputLength?: number;

  /**
   * Hard byte cap for `readFiles()`, `readFile()`, `readBinaryFile()`, and
   * `readTextFile()`. Defaults to 10 MiB.
   */
  readonly maxReadBytes?: number;
};

/**
 * Options for decorating a `SandboxWorkspace` with HarnessAgent control layers.
 */
export type ScopedSandboxWorkspaceOptions = {
  /**
   * Underlying sandbox workspace to delegate operations to.
   */
  workspace: SandboxWorkspace;

  /**
   * Absolute POSIX directory used as the base for resolving relative paths in
   * file methods and as the default `workingDirectory` for `run` and `spawn`.
   */
  workDir: string;

  /**
   * Optional resource limits for sandbox-to-host I/O. Defaults protect the
   * shared host process from unbounded command output and file reads.
   */
  limits?: ScopedSandboxSessionLimits;
};

/**
 * Options for decorating a `Sandbox` with HarnessAgent control layers.
 *
 * Designed as an extensible options object so additional control layers (such
 * as path restrictions or fencing) can be added alongside `workDir` without
 * changing call sites.
 */
export type ScopedSandboxSessionOptions = {
  /**
   * Underlying sandbox to delegate operations to.
   */
  sandbox: Sandbox;

  /**
   * Absolute POSIX directory used as the base for resolving relative paths in
   * file methods and as the default `workingDirectory` for `run` and `spawn`.
   */
  workDir: string;

  /**
   * Optional resource limits for sandbox-to-host I/O. Defaults protect the
   * shared host process from unbounded command output and file reads.
   */
  limits?: ScopedSandboxSessionLimits;
};

/**
 * Resolves a file path or command `workingDirectory` against `workDir`:
 * defaults to `workDir` when omitted, resolves relative paths against
 * `workDir`, and leaves absolute paths unchanged.
 */
function resolveScopedPath(options: {
  /**
   * Absolute POSIX base directory.
   */
  workDir: string;

  /**
   * Target path or working directory supplied by the caller.
   */
  path?: string;
}): string {
  const { workDir, path } = options;
  if (path === undefined) {
    return workDir;
  }
  return posix.isAbsolute(path) ? path : posix.join(workDir, path);
}

/**
 * Builds an error describing a sandbox file read that exceeded the configured
 * byte cap.
 */
function createReadSizeLimitError(options: {
  path: string;
  maxBytes: number;
}): Error {
  return new Error(
    `Sandbox file ${JSON.stringify(options.path)} exceeds the maximum readable size of ${options.maxBytes} bytes.`,
  );
}

/**
 * Wraps a readable byte stream with a hard byte ceiling, cancelling the
 * upstream reader and erroring the downstream stream on overflow.
 */
function createByteCappedStream(options: {
  stream: ReadableStream<Uint8Array>;
  maxBytes: number;
  path: string;
}): ReadableStream<Uint8Array> {
  const { stream, maxBytes, path } = options;
  const reader = stream.getReader();
  let total = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (value != null) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          controller.error(createReadSizeLimitError({ path, maxBytes }));
          return;
        }
        controller.enqueue(value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/**
 * Collects a readable byte stream into a single `Uint8Array`, cancelling the
 * reader and throwing if cumulative bytes exceed `maxBytes`.
 */
async function collectBoundedStream(options: {
  stream: ReadableStream<Uint8Array>;
  maxBytes: number;
  path: string;
}): Promise<Uint8Array> {
  const { stream, maxBytes, path } = options;
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value != null) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw createReadSizeLimitError({ path, maxBytes });
        }
        chunks.push(value);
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

/**
 * Wraps a `SandboxWorkspace` in a decorator that scopes relative file paths and
 * command working directories to `workDir`, bounds `run()` output through
 * `runBoundedSandboxCommand`, and caps `readFiles()`, `readFile()`,
 * `readBinaryFile()`, and `readTextFile()` reads at `maxReadBytes`.
 */
export function createScopedSandboxWorkspace(
  options: ScopedSandboxWorkspaceOptions,
): SandboxWorkspace {
  const { workspace, workDir, limits } = options;
  if (!posix.isAbsolute(workDir)) {
    throw new Error(
      `createScopedSandboxSession: \`workDir\` must be an absolute POSIX path, received ${JSON.stringify(workDir)}.`,
    );
  }
  const maxRunOutputLength =
    limits?.maxRunOutputLength ?? DEFAULT_MAX_RUN_OUTPUT_LENGTH;
  const maxReadBytes = limits?.maxReadBytes ?? DEFAULT_MAX_READ_BYTES;

  function spawn(
    spawnOptions: SandboxSpawnOptionsWithStdin,
  ): Promise<WritableSandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptionsWithoutStdin,
  ): Promise<SandboxProcess>;
  function spawn(spawnOptions: SandboxSpawnOptions): Promise<SandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptions,
  ): Promise<SandboxProcess | WritableSandboxProcess> {
    return workspace.spawn({
      ...spawnOptions,
      workingDirectory: resolveScopedPath({
        workDir,
        path: spawnOptions.workingDirectory,
      }),
    });
  }

  const readFiles: SandboxWorkspace['readFiles'] = async opts => {
    const resolvedPaths = opts.paths.map(path =>
      resolveScopedPath({ workDir, path }),
    );
    const entries = await workspace.readFiles({
      ...opts,
      paths: resolvedPaths,
    });
    return entries.map((entry, index) => {
      const displayPath = opts.paths[index] ?? entry.path;
      return {
        path: displayPath,
        content:
          entry.content == null
            ? null
            : createByteCappedStream({
                stream: entry.content,
                maxBytes: maxReadBytes,
                path: displayPath,
              }),
      };
    });
  };

  const readFile: SandboxWorkspace['readFile'] = async opts => {
    const stream = await workspace.readFile({
      ...opts,
      path: resolveScopedPath({ workDir, path: opts.path }),
    });
    if (stream == null) return null;
    return createByteCappedStream({
      stream,
      maxBytes: maxReadBytes,
      path: opts.path,
    });
  };

  const readBinaryFile: SandboxWorkspace['readBinaryFile'] = async opts => {
    const readOpts: {
      path: string;
      abortSignal?: AbortSignal;
      providerOptions?: SandboxReadBinaryFileOptions['providerOptions'];
    } = {
      path: resolveScopedPath({ workDir, path: opts.path }),
    };
    if (opts.abortSignal !== undefined) {
      readOpts.abortSignal = opts.abortSignal;
    }
    if (opts.providerOptions !== undefined) {
      readOpts.providerOptions = opts.providerOptions;
    }
    const stream = await workspace.readFile(readOpts);
    if (stream == null) return null;
    return collectBoundedStream({
      stream,
      maxBytes: maxReadBytes,
      path: opts.path,
    });
  };

  const readTextFile: SandboxWorkspace['readTextFile'] = async opts => {
    const readOpts: {
      path: string;
      abortSignal?: AbortSignal;
      providerOptions?: SandboxReadBinaryFileOptions['providerOptions'];
    } = {
      path: opts.path,
    };
    if (opts.abortSignal !== undefined) {
      readOpts.abortSignal = opts.abortSignal;
    }
    if (opts.providerOptions !== undefined) {
      readOpts.providerOptions = opts.providerOptions;
    }
    const bytes = await readBinaryFile(readOpts);
    if (bytes == null) return null;
    const text = new TextDecoder(opts.encoding ?? 'utf-8').decode(bytes);
    return extractLines({
      text,
      startLine: opts.startLine,
      endLine: opts.endLine,
    });
  };

  const writeFiles: SandboxWorkspace['writeFiles'] = opts =>
    workspace.writeFiles({
      ...opts,
      files: opts.files.map(file => ({
        ...file,
        path: resolveScopedPath({ workDir, path: file.path }),
      })),
    });

  const run: SandboxWorkspace['run'] = async opts => {
    const runOpts: {
      workspace: SandboxWorkspace;
      command: string;
      workingDirectory: string;
      env?: Readonly<Record<string, string>>;
      abortSignal?: AbortSignal;
      maxOutputLength: number;
    } = {
      workspace,
      command: opts.command,
      workingDirectory: resolveScopedPath({
        workDir,
        path: opts.workingDirectory,
      }),
      maxOutputLength: maxRunOutputLength,
    };
    if (opts.env !== undefined) {
      runOpts.env = opts.env;
    }
    if (opts.abortSignal !== undefined) {
      runOpts.abortSignal = opts.abortSignal;
    }
    const result = await runBoundedSandboxCommand(runOpts);
    return {
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };

  return {
    spawn,
    run,
    readFiles,
    readFile,
    readBinaryFile,
    readTextFile,
    writeFiles,
  };
}

/**
 * Wraps a `Sandbox` in a decorator that enforces the configured control layers
 * on its `workspace` (scoping relative file paths and command working
 * directories to `workDir`, and bounding sandbox-to-host I/O) while delegating
 * lifecycle and network configuration methods to the underlying sandbox.
 */
export function createScopedSandboxSession(
  options: ScopedSandboxSessionOptions,
): Sandbox {
  const { sandbox, workDir, limits } = options;
  const scopedWorkspace = createScopedSandboxWorkspace({
    workspace: sandbox.workspace,
    workDir,
    limits,
  });

  return {
    get id() {
      return sandbox.id;
    },
    workspace: scopedWorkspace,
    getStatus: opts => sandbox.getStatus(opts),
    stop: opts => sandbox.stop(opts),
    resume: opts => sandbox.resume(opts),
    delete: opts => sandbox.delete(opts),
    getPortEndpoint: opts => sandbox.getPortEndpoint(opts),
    setNetworkPolicy: opts => sandbox.setNetworkPolicy(opts),
    addRequestTransformations: opts => sandbox.addRequestTransformations(opts),
  };
}
