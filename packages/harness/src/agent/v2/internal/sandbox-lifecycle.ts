import { posix } from 'node:path';
import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import { runBoundedSandboxCommand } from '../../../utils/run-sandbox-command';
import { sandboxPathExists } from '../../../utils/sandbox-path-exists';
import type { HarnessAgentSandboxConfig } from '../../harness-agent-settings';
import { createScopedSandboxWorkspace } from './create-scoped-sandbox-session';

const BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH = 8192;
const BOOTSTRAP_LOCK_POLL_INTERVAL_MS = 50;
const inFlightBootstraps = new WeakMap<Sandbox, Map<string, Promise<void>>>();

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
 * Runs `onBootstrap` under a per-`(sandbox, bootstrapHash)` sandbox lock
 * directory so concurrent callers across processes cannot run the callback
 * twice for the same hash.
 */
async function runSandboxOnBootstrapLocked(options: {
  sandbox: Sandbox;
  workDir?: string;
  bootstrapHash: string;
  onBootstrap: NonNullable<HarnessAgentSandboxConfig['onBootstrap']>;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const { sandbox, workDir, bootstrapHash, onBootstrap, abortSignal } = options;
  const workspace = sandbox.workspace;
  const markerPath = await resolveOnBootstrapMarkerPath({
    workspace,
    bootstrapHash,
    abortSignal,
  });
  const existingMarker = await sandboxPathExists({
    sandbox: workspace,
    path: markerPath,
    abortSignal,
  });
  if (existingMarker) {
    return;
  }

  const markerDir = posix.dirname(markerPath);
  const lockPath = `${markerPath}.lock`;
  const markerDirResult = await runBoundedSandboxCommand({
    workspace,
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
    const lockResult = await runBoundedSandboxCommand({
      workspace,
      command: 'mkdir "$LOCK_DIR"',
      env: { LOCK_DIR: lockPath },
      maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
      abortSignal,
    });
    if (lockResult.exitCode === 0) {
      lockAcquired = true;
      break;
    }
    const markerWhileWaiting = await sandboxPathExists({
      sandbox: workspace,
      path: markerPath,
      abortSignal,
    });
    if (markerWhileWaiting) {
      return;
    }
    await waitForBootstrapPoll({
      ms: BOOTSTRAP_LOCK_POLL_INTERVAL_MS,
      abortSignal,
    });
  }

  try {
    const recheckedMarker = await sandboxPathExists({
      sandbox: workspace,
      path: markerPath,
      abortSignal,
    });
    if (recheckedMarker) {
      return;
    }

    const defaultWorkingDirectory = await resolveDefaultWorkingDirectory({
      workspace,
      abortSignal,
    });
    const bootstrapWorkDir =
      workDir == null
        ? defaultWorkingDirectory
        : posix.join(defaultWorkingDirectory, workDir);

    const mkdirResult = await runBoundedSandboxCommand({
      workspace,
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

    const scopedWorkspace = createScopedSandboxWorkspace({
      workspace,
      workDir: bootstrapWorkDir,
    });
    await onBootstrap({
      workspace: scopedWorkspace,
      workDir: bootstrapWorkDir,
      abortSignal,
    });

    await workspace.writeFiles({
      files: [{ path: markerPath, content: '' }],
      abortSignal,
    });
  } finally {
    try {
      await runBoundedSandboxCommand({
        workspace,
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
 * The callback receives the sandbox's `SandboxWorkspace` scoped to
 * `bootstrapWorkDir` (the sandbox's default working directory, or
 * `sandboxConfig.workDir` relative to it when configured).
 */
export async function runSandboxOnBootstrap(options: {
  /**
   * Raw sandbox to bootstrap.
   */
  sandbox: Sandbox;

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
  const { sandbox, bootstrapHash } = options;
  let byHash = inFlightBootstraps.get(sandbox);
  if (byHash == null) {
    byHash = new Map();
    inFlightBootstraps.set(sandbox, byHash);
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
   * Sandbox workspace whose home directory stores the marker.
   */
  workspace: SandboxWorkspace;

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
    sandbox: options.workspace,
    abortSignal: options.abortSignal,
  });
  return posix.join(
    homeDir,
    '.ai-sdk-harness',
    '.on-bootstrap',
    `${filename}.ok`,
  );
}

/**
 * Resolves the sandbox user's home directory (`$HOME`).
 */
export async function resolveSandboxHomeDir(options: {
  /**
   * Sandbox or workspace to inspect.
   */
  sandbox: Sandbox | SandboxWorkspace;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string> {
  const workspace =
    'workspace' in options.sandbox
      ? options.sandbox.workspace
      : options.sandbox;
  const result = await runBoundedSandboxCommand({
    workspace,
    command: 'printf %s "$HOME"',
    maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
    abortSignal: options.abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve sandbox home directory (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  const home = result.stdout.trim();
  if (!posix.isAbsolute(home)) {
    throw new Error(
      `Failed to resolve sandbox home directory: expected an absolute path, got ${JSON.stringify(home)}.`,
    );
  }
  return home === '/' ? '/' : home.replace(/\/+$/, '');
}

/**
 * Returns the sandbox's default working directory without a trailing slash.
 */
async function resolveDefaultWorkingDirectory(options: {
  /**
   * Sandbox workspace to inspect.
   */
  workspace: SandboxWorkspace;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string> {
  const { workspace, abortSignal } = options;
  const result = await runBoundedSandboxCommand({
    workspace,
    command: 'pwd',
    maxOutputLength: BOOTSTRAP_COMMAND_MAX_OUTPUT_LENGTH,
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve sandbox default working directory (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  const cwd = result.stdout.trim();
  if (!posix.isAbsolute(cwd)) {
    throw new Error(
      `Failed to resolve sandbox default working directory: expected an absolute path, got ${JSON.stringify(cwd)}.`,
    );
  }
  return cwd === '/' ? '/' : cwd.replace(/\/+$/, '');
}
