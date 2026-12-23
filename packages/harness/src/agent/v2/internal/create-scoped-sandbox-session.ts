import {
  extractLines,
  type Experimental_SandboxProcess as SandboxProcess,
  type Experimental_SandboxSession as SandboxSession,
  type Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  type Experimental_SandboxSpawnOptionsWithoutStdin as SandboxSpawnOptionsWithoutStdin,
  type Experimental_SandboxSpawnOptionsWithStdin as SandboxSpawnOptionsWithStdin,
  type Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import {
  getRootSandboxSession,
  ROOT_SANDBOX_SESSION_SYMBOL,
} from '../../../utils/sandbox-home-dir';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import {
  assertSupportedScopedSandboxPath,
  isAbsolutePathForRoot,
  isAbsoluteSandboxPath,
  joinSandboxPath,
} from './sandbox-path';

const DEFAULT_MAX_RUN_OUTPUT_LENGTH = 8 * 1024 * 1024;
const DEFAULT_MAX_READ_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_DIRECTORY_ENTRIES = 10_000;

/**
 * Resource bounds enforced by `createScopedSandboxSession` on sandbox-to-host
 * I/O operations.
 */
export type ScopedSandboxSessionLimits = {
  /**
   * Default and maximum UTF-16 output length per stream for `run()`.
   * Defaults to 8 MiB; caller-supplied `maxOutputLength` is clamped to this
   * ceiling.
   */
  readonly maxRunOutputLength?: number;

  /**
   * Hard byte cap for `readFile()`, `readBinaryFile()`, and `readTextFile()`.
   * Defaults to 10 MiB.
   */
  readonly maxReadBytes?: number;

  /**
   * Maximum number of entries returned by `listDirectory()`.
   * Defaults to 10_000.
   */
  readonly maxDirectoryEntries?: number;
};

/**
 * Options for decorating a `SandboxSession` with HarnessAgent control layers.
 *
 * Designed as an extensible options object so additional control layers (such
 * as path restrictions or fencing) can be added alongside `workDir` without
 * changing call sites.
 */
export type ScopedSandboxSessionOptions<
  TSession extends SandboxSession | HarnessV2NetworkSandboxSession =
    | SandboxSession
    | HarnessV2NetworkSandboxSession,
> = {
  /**
   * Underlying sandbox session to delegate operations to.
   */
  session: TSession;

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
 * Returns the restricted session of a network sandbox session, and a plain
 * sandbox session as is, so that the code it is handed to gets no network or
 * lifecycle methods.
 */
export function restrictSandboxSession(options: {
  /**
   * Sandbox session to restrict.
   */
  session: SandboxSession | HarnessV2NetworkSandboxSession;
}): SandboxSession {
  const { session } = options;
  return 'restricted' in session ? session.restricted() : session;
}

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
  assertSupportedScopedSandboxPath({ workDir, path });
  return isAbsolutePathForRoot({ path, root: workDir })
    ? path
    : joinSandboxPath({ base: workDir, paths: [path] });
}

/**
 * Return type of `createScopedSandboxSession`, preserving whether the input was
 * a `HarnessV2NetworkSandboxSession` or a plain `SandboxSession`.
 */
export type ScopedSandboxSession<
  TSession extends SandboxSession | HarnessV2NetworkSandboxSession,
> = TSession extends HarnessV2NetworkSandboxSession
  ? HarnessV2NetworkSandboxSession
  : SandboxSession;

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
 * Wraps a `SandboxSession` in a decorator that enforces the configured control
 * layers (scoping relative file paths and command working directories to
 * `workDir`, and bounding sandbox-to-host I/O).
 *
 * Returns the same kind of session it is given. A plain `SandboxSession`
 * stays plain (`description`, the 9 file/path methods, `run`, and `spawn`),
 * without exposing any other members of the underlying session. A
 * `HarnessV2NetworkSandboxSession` stays one: its network and lifecycle
 * members are forwarded, `defaultWorkingDirectory` is `workDir`, and
 * `restricted()` returns its restricted session scoped to `workDir`.
 */
export function createScopedSandboxSession<
  TSession extends SandboxSession | HarnessV2NetworkSandboxSession,
>(
  options: ScopedSandboxSessionOptions<TSession>,
): ScopedSandboxSession<TSession> {
  const { session, workDir, limits } = options;
  if (!isAbsoluteSandboxPath(workDir)) {
    throw new Error(
      `createScopedSandboxSession: \`workDir\` must be an absolute path, received ${JSON.stringify(workDir)}.`,
    );
  }
  const maxRunOutputLength =
    limits?.maxRunOutputLength ?? DEFAULT_MAX_RUN_OUTPUT_LENGTH;
  const maxReadBytes = limits?.maxReadBytes ?? DEFAULT_MAX_READ_BYTES;
  const maxDirectoryEntries =
    limits?.maxDirectoryEntries ?? DEFAULT_MAX_DIRECTORY_ENTRIES;

  function spawn(
    spawnOptions: SandboxSpawnOptionsWithStdin,
  ): PromiseLike<WritableSandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptionsWithoutStdin,
  ): PromiseLike<SandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptions,
  ): PromiseLike<SandboxProcess | WritableSandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptions,
  ): PromiseLike<SandboxProcess | WritableSandboxProcess> {
    return session.spawn({
      ...spawnOptions,
      workingDirectory: resolveScopedPath({
        workDir,
        path: spawnOptions.workingDirectory,
      }),
    });
  }

  const readFile: SandboxSession['readFile'] = async opts => {
    const stream = await session.readFile({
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

  const readBinaryFile: SandboxSession['readBinaryFile'] = async opts => {
    const readOpts: { path: string; abortSignal?: AbortSignal } = {
      path: resolveScopedPath({ workDir, path: opts.path }),
    };
    if (opts.abortSignal !== undefined) {
      readOpts.abortSignal = opts.abortSignal;
    }
    const stream = await session.readFile(readOpts);
    if (stream == null) return null;
    return collectBoundedStream({
      stream,
      maxBytes: maxReadBytes,
      path: opts.path,
    });
  };

  const readTextFile: SandboxSession['readTextFile'] = async opts => {
    const readOpts: { path: string; abortSignal?: AbortSignal } = {
      path: opts.path,
    };
    if (opts.abortSignal !== undefined) {
      readOpts.abortSignal = opts.abortSignal;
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

  const scoped: SandboxSession = {
    get description() {
      return session.description;
    },
    readFile,
    readBinaryFile,
    readTextFile,
    writeFile: opts =>
      session.writeFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    writeBinaryFile: opts =>
      session.writeBinaryFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    writeTextFile: opts =>
      session.writeTextFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    stat: opts =>
      session.stat({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    listDirectory: async opts => {
      const entries = await session.listDirectory({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      });
      if (entries == null) return null;
      return entries.length > maxDirectoryEntries
        ? entries.slice(0, maxDirectoryEntries)
        : entries;
    },
    deleteFile: opts =>
      session.deleteFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    spawn,
    run: opts => {
      const effectiveMaxOutputLength =
        opts.maxOutputLength === undefined
          ? maxRunOutputLength
          : Math.min(Math.max(0, opts.maxOutputLength), maxRunOutputLength);
      return session.run({
        ...opts,
        workingDirectory: resolveScopedPath({
          workDir,
          path: opts.workingDirectory,
        }),
        maxOutputLength: effectiveMaxOutputLength,
      });
    },
  };
  const rootSession = getRootSandboxSession(session);
  Object.defineProperty(scoped, ROOT_SANDBOX_SESSION_SYMBOL, {
    value: rootSession,
    configurable: true,
  });
  if (!('restricted' in session)) {
    return scoped as ScopedSandboxSession<TSession>;
  }

  const setNetworkPolicy = session.setNetworkPolicy?.bind(session);
  const setRequestTransformations =
    session.setRequestTransformations?.bind(session);
  const addRequestTransformations =
    session.addRequestTransformations?.bind(session);
  const setPorts = session.setPorts?.bind(session);
  const scopedNetworkSession: HarnessV2NetworkSandboxSession = {
    ...scoped,
    get description() {
      return session.description;
    },
    get id() {
      return session.id;
    },
    defaultWorkingDirectory: workDir,
    get ports() {
      return session.ports;
    },
    getPortEndpoint: opts => session.getPortEndpoint(opts),
    getPortUrl: opts => session.getPortUrl(opts),
    stop: () => session.stop(),
    destroy: () => session.destroy(),
    ...(setNetworkPolicy != null && { setNetworkPolicy }),
    ...(setRequestTransformations != null && { setRequestTransformations }),
    ...(addRequestTransformations != null && { addRequestTransformations }),
    ...(setPorts != null && { setPorts }),
    restricted: () => {
      const restrictedScoped = createScopedSandboxSession({
        session: session.restricted(),
        workDir,
        limits,
      });
      Object.defineProperty(restrictedScoped, ROOT_SANDBOX_SESSION_SYMBOL, {
        value: rootSession,
        configurable: true,
      });
      return restrictedScoped;
    },
  };
  Object.defineProperty(scopedNetworkSession, ROOT_SANDBOX_SESSION_SYMBOL, {
    value: rootSession,
  });
  return scopedNetworkSession;
}
