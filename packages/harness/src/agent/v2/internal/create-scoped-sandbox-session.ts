import { posix } from 'node:path';
import type {
  Experimental_SandboxProcess as SandboxProcess,
  Experimental_SandboxSession as SandboxSession,
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  Experimental_SandboxSpawnOptionsWithoutStdin as SandboxSpawnOptionsWithoutStdin,
  Experimental_SandboxSpawnOptionsWithStdin as SandboxSpawnOptionsWithStdin,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';

/**
 * Options for decorating a `SandboxSession` with HarnessAgent control layers.
 *
 * Designed as an extensible options object so additional control layers (such
 * as path restrictions or fencing) can be added alongside `workDir` without
 * changing call sites.
 */
export type ScopedSandboxSessionOptions = {
  /**
   * Underlying sandbox session to delegate operations to.
   */
  session: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Absolute POSIX directory used as the base for resolving relative paths in
   * file methods and as the default `workingDirectory` for `run` and `spawn`.
   */
  workDir: string;
};

/**
 * Sandbox session that `createScopedSandboxSession()` returns: the plain
 * `SandboxSession` surface, plus the sandbox's request transformations when
 * it supports them.
 */
export type ScopedSandboxSession = SandboxSession & {
  /**
   * Adds request transformations to the underlying sandbox, e.g. so that an
   * adapter whose runtime calls a model API from inside the sandbox can keep
   * the credential outside of it.
   */
  addRequestTransformations?: NonNullable<
    HarnessV2NetworkSandboxSession['addRequestTransformations']
  >;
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
 * Wraps a `SandboxSession` in a decorator that enforces the configured control
 * layers (scoping relative file paths and command working directories to
 * `workDir`).
 *
 * Returns a plain `SandboxSession` (`description`, the 9 file/path methods,
 * `run`, and `spawn`), without exposing network-sandbox lifecycle methods such
 * as `stop()` or `destroy()`. A sandbox's `addRequestTransformations()` is
 * forwarded as is when it has one.
 */
export function createScopedSandboxSession(
  options: ScopedSandboxSessionOptions,
): ScopedSandboxSession {
  const { session, workDir } = options;
  if (!posix.isAbsolute(workDir)) {
    throw new Error(
      `createScopedSandboxSession: \`workDir\` must be an absolute POSIX path, received ${JSON.stringify(workDir)}.`,
    );
  }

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

  const scoped: ScopedSandboxSession = {
    get description() {
      return session.description;
    },
    readFile: opts =>
      session.readFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    readBinaryFile: opts =>
      session.readBinaryFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    readTextFile: opts =>
      session.readTextFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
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
    listDirectory: opts =>
      session.listDirectory({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    deleteFile: opts =>
      session.deleteFile({
        ...opts,
        path: resolveScopedPath({ workDir, path: opts.path }),
      }),
    spawn,
    run: opts =>
      session.run({
        ...opts,
        workingDirectory: resolveScopedPath({
          workDir,
          path: opts.workingDirectory,
        }),
      }),
  };
  const addRequestTransformations =
    'addRequestTransformations' in session
      ? session.addRequestTransformations
      : undefined;
  if (typeof addRequestTransformations === 'function') {
    scoped.addRequestTransformations = transformations =>
      addRequestTransformations.call(session, transformations);
  }
  return scoped;
}
