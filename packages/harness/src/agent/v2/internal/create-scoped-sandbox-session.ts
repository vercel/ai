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
  return posix.isAbsolute(path) ? path : posix.join(workDir, path);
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
 * Wraps a `SandboxSession` in a decorator that enforces the configured control
 * layers (scoping relative file paths and command working directories to
 * `workDir`).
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

  const scoped: SandboxSession = {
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
    restricted: () =>
      createScopedSandboxSession({ session: session.restricted(), workDir }),
  };
  return scopedNetworkSession as ScopedSandboxSession<TSession>;
}
