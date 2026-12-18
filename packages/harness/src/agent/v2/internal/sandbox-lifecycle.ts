import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import type { HarnessAgentSandboxConfig } from '../../harness-agent-settings';
import {
  createScopedSandboxSession,
  restrictSandboxSession,
} from './create-scoped-sandbox-session';
import {
  dirnameSandboxPath,
  joinSandboxPath,
  normalizeSandboxRootPath,
} from './sandbox-path';

const BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH = 8192;
const BOOTSTRAP_LOCK_POLL_INTERVAL_MS = 50;
const inFlightBootstraps = new WeakMap<
  SandboxSession,
  Map<string, Promise<void>>
>();

/**
 * Waits for `ms` milliseconds, rejecting immediately if `abortSignal` aborts.
 */
function waitForBootstrapPoll(options: {
  ms: number;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const { ms, abortSignal } = options;
  if (abortSignal?.aborted) {
    return Promise.reject(abortSignal.reason);
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortSignal?.reason);
    };
    const timer = setTimeout(() => {
      abortSignal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    abortSignal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Runs `onBootstrap` under a per-`(session, bootstrapHash)` sandbox lock
 * directory so concurrent callers across processes cannot run the callback
 * twice for the same hash.
 */
async function runSandboxOnBootstrapLocked(options: {
  session: SandboxSession | HarnessV2NetworkSandboxSession;
  workDir?: string;
  bootstrapHash: string;
  onBootstrap: NonNullable<HarnessAgentSandboxConfig['onBootstrap']>;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const { session, workDir, bootstrapHash, onBootstrap, abortSignal } = options;
  const markerPath = await resolveOnBootstrapMarkerPath({
    session,
    bootstrapHash,
    abortSignal,
  });
  const existingMarker = await session.stat({
    path: markerPath,
    abortSignal,
  });
  if (existingMarker !== null) {
    return;
  }

  const markerDir = dirnameSandboxPath(markerPath);
  const lockPath = `${markerPath}.lock`;
  const markerDirResult = await session.run({
    command: 'mkdir -p "$MARKER_DIR"',
    env: { MARKER_DIR: markerDir },
    maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
    abortSignal,
  });
  if (markerDirResult.exitCode !== 0) {
    throw new Error(
      `Failed to create onBootstrap marker directory: ${markerDirResult.stderr || markerDirResult.stdout}`,
    );
  }

  let lockAcquired = false;
  while (!lockAcquired) {
    const lockResult = await session.run({
      command: 'mkdir "$LOCK_DIR"',
      env: { LOCK_DIR: lockPath },
      maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
      abortSignal,
    });
    if (lockResult.exitCode === 0) {
      lockAcquired = true;
      break;
    }
    const markerWhileWaiting = await session.stat({
      path: markerPath,
      abortSignal,
    });
    if (markerWhileWaiting !== null) {
      return;
    }
    await waitForBootstrapPoll({
      ms: BOOTSTRAP_LOCK_POLL_INTERVAL_MS,
      abortSignal,
    });
  }

  try {
    const recheckedMarker = await session.stat({
      path: markerPath,
      abortSignal,
    });
    if (recheckedMarker !== null) {
      return;
    }

    const defaultWorkingDirectory = await resolveDefaultWorkingDirectory({
      session,
      abortSignal,
    });
    const bootstrapWorkDir =
      workDir == null
        ? defaultWorkingDirectory
        : joinSandboxPath({ base: defaultWorkingDirectory, paths: [workDir] });

    const mkdirResult = await session.run({
      command: 'mkdir -p "$WORK_DIR"',
      env: { WORK_DIR: bootstrapWorkDir },
      maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
      abortSignal,
    });
    if (mkdirResult.exitCode !== 0) {
      throw new Error(
        `Failed to create sandbox work directory ${bootstrapWorkDir} (exit ${mkdirResult.exitCode}): ${mkdirResult.stderr || mkdirResult.stdout}`,
      );
    }

    const scopedSession = createScopedSandboxSession({
      session: restrictSandboxSession({ session }),
      workDir: bootstrapWorkDir,
    });
    await onBootstrap({
      session: scopedSession,
      workDir: bootstrapWorkDir,
      abortSignal,
    });

    await session.writeTextFile({
      path: markerPath,
      content: '',
      abortSignal,
    });
  } finally {
    try {
      await session.run({
        command: 'rmdir "$LOCK_DIR" 2>/dev/null || true',
        env: { LOCK_DIR: lockPath },
        maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
      });
    } catch {
      /*
       * Best-effort lock cleanup; do not mask an error thrown by `onBootstrap`.
       */
    }
  }
}

/**
 * Runs the caller-supplied `sandboxConfig.onBootstrap` callback against a
 * sandbox once per `bootstrapHash`, skipping execution when the marker file
 * written by a prior run (or by `createHarnessSandboxTemplate`) already exists.
 *
 * The callback receives the sandbox's restricted `SandboxSession` scoped to
 * `bootstrapWorkDir` (the sandbox's default working directory, or
 * `sandboxConfig.workDir` relative to it when configured).
 */
export async function runSandboxOnBootstrap(options: {
  /**
   * Raw sandbox session to bootstrap.
   */
  session: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Normalized `sandboxConfig.workDir`, relative to the sandbox's default
   * working directory, if configured.
   */
  workDir?: string;

  /**
   * Caller-controlled identity for `onBootstrap`.
   */
  bootstrapHash: string;

  /**
   * Caller-supplied bootstrap callback.
   */
  onBootstrap: NonNullable<HarnessAgentSandboxConfig['onBootstrap']>;

  /**
   * Aborts sandbox commands and is forwarded to `onBootstrap`.
   */
  abortSignal?: AbortSignal;
}): Promise<void> {
  const { session, bootstrapHash } = options;
  let byHash = inFlightBootstraps.get(session);
  if (byHash == null) {
    byHash = new Map();
    inFlightBootstraps.set(session, byHash);
  }
  const existing = byHash.get(bootstrapHash);
  if (existing != null) {
    return existing;
  }

  const runPromise = runSandboxOnBootstrapLocked(options).finally(() => {
    byHash.delete(bootstrapHash);
  });
  byHash.set(bootstrapHash, runPromise);
  return runPromise;
}

/**
 * Computes the on-bootstrap marker path inside the sandbox, matching the
 * `<home>/.ai-sdk-harness/.on-bootstrap/<sha256(bootstrapHash)>.ok` convention
 * used by `createHarnessSandboxTemplate`.
 */
async function resolveOnBootstrapMarkerPath(options: {
  /**
   * Sandbox session whose home directory stores the marker.
   */
  session: SandboxSession;

  /**
   * Caller-controlled bootstrap hash.
   */
  bootstrapHash: string;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(options.bootstrapHash),
    ),
  );
  const filename = Array.from(digest, byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const homeDir = await resolveSandboxHomeDir({
    session: options.session,
    abortSignal: options.abortSignal,
  });
  return joinSandboxPath({
    base: homeDir,
    paths: ['.ai-sdk-harness', '.on-bootstrap', `${filename}.ok`],
  });
}

/**
 * Resolves the sandbox user's home directory (`$HOME`).
 */
export async function resolveSandboxHomeDir(options: {
  /**
   * Sandbox session to inspect.
   */
  session: SandboxSession;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string> {
  const result = await options.session.run({
    command: 'printf %s "$HOME"',
    maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
    abortSignal: options.abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve sandbox home directory (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  const rawHome = result.stdout.trim();
  const home = normalizeSandboxRootPath(rawHome);
  if (home == null) {
    throw new Error(
      `Failed to resolve sandbox home directory: expected an absolute path, got ${JSON.stringify(rawHome)}.`,
    );
  }
  return home;
}

/**
 * Returns the sandbox's default working directory without a trailing slash.
 */
async function resolveDefaultWorkingDirectory(options: {
  /**
   * Sandbox session to inspect.
   */
  session: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string> {
  const { session, abortSignal } = options;
  if ('defaultWorkingDirectory' in session) {
    return session.defaultWorkingDirectory;
  }
  const result = await session.run({
    command: 'pwd',
    maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve sandbox default working directory (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  const rawCwd = result.stdout.trim();
  const cwd = normalizeSandboxRootPath(rawCwd);
  if (cwd == null) {
    throw new Error(
      `Failed to resolve sandbox default working directory: expected an absolute path, got ${JSON.stringify(rawCwd)}.`,
    );
  }
  return cwd;
}
