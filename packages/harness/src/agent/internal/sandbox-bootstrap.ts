import { posix } from 'node:path';
import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import type { HarnessV1Bootstrap } from '../../v1';
import {
  encodeHarnessPathSegment,
  harnessStateDirectoryPath,
} from '../../utils/harness-state-directory-path';
import { resolveSandboxDefaultWorkingDirectory } from '../../utils/resolve-sandbox-default-working-directory';
import { runBoundedSandboxCommand } from '../../utils/run-sandbox-command';
import { resolveSandboxHomeDir } from '../../utils/sandbox-home-dir';
import { MAX_DIAGNOSTIC_OUTPUT_LENGTH } from '../../utils/sandbox-output-limits';
import type { HarnessAgentSandboxConfig } from '../harness-agent-settings';
import { applyBootstrapRecipe } from './bootstrap-recipe';
import {
  hasOnBootstrapMarker,
  writeOnBootstrapMarker,
} from './on-bootstrap-marker';

type SandboxBootstrapSettings = Omit<HarnessAgentSandboxConfig, 'onSession'>;

export function validateSandboxBootstrapSettings(
  settings: SandboxBootstrapSettings,
): void {
  if ((settings.onBootstrap == null) !== (settings.bootstrapHash == null)) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.onBootstrap` and `sandboxConfig.bootstrapHash` must be provided together.',
    );
  }

  if (settings.workDir != null) {
    normalizeSandboxWorkDir(settings.workDir);
  }
}

export function normalizeSandboxWorkDir(workDir: string): string {
  if (workDir.length === 0) {
    throw new Error('HarnessAgent: `sandboxConfig.workDir` must not be empty.');
  }
  if (workDir.includes('\0')) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.workDir` must not contain NUL.',
    );
  }
  if (workDir.includes('\\')) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.workDir` must use POSIX path separators.',
    );
  }
  if (posix.isAbsolute(workDir)) {
    throw new Error('HarnessAgent: `sandboxConfig.workDir` must be relative.');
  }

  const normalized = posix.normalize(workDir);
  if (
    ((normalized === '.' || normalized === './') && workDir !== '.') ||
    normalized === '..' ||
    normalized.startsWith('../')
  ) {
    throw new Error(
      'HarnessAgent: `sandboxConfig.workDir` must stay inside the sandbox default working directory.',
    );
  }
  return normalized;
}

export function resolveSessionWorkDir({
  defaultWorkingDirectory,
  harnessId,
  sessionId,
  workDir,
}: {
  readonly defaultWorkingDirectory: string;
  readonly harnessId: string;
  readonly sessionId: string;
  readonly workDir?: string;
}): string {
  return joinSandboxPath({
    base: defaultWorkingDirectory,
    path:
      workDir ??
      `${encodeHarnessPathSegment(harnessId)}-${encodeHarnessPathSegment(sessionId)}`,
  });
}

export async function runSandboxBootstrap({
  workspace,
  recipe,
  recipeIdentity,
  workDir,
  onBootstrap,
  bootstrapHash,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly recipe?: HarnessV1Bootstrap;
  readonly recipeIdentity?: string;
  readonly workDir?: string;
  readonly onBootstrap?: SandboxBootstrapSettings['onBootstrap'];
  readonly bootstrapHash?: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  if (recipe == null && onBootstrap == null) return;

  if (recipe != null && recipeIdentity != null) {
    await applyBootstrapRecipe({
      workspace,
      recipe,
      identity: recipeIdentity,
      // Harness infrastructure always lives under the sandbox's own HOME,
      // never the working directory resolved below for the caller's own
      // `onBootstrap` hook.
      stateDirectory: harnessStateDirectoryPath({
        sandboxHomeDir: await resolveSandboxHomeDir({
          sandbox: workspace,
          abortSignal,
        }),
      }),
      abortSignal,
    });
  }

  if (onBootstrap == null) return;

  if (
    bootstrapHash != null &&
    (await hasOnBootstrapMarker({ workspace, bootstrapHash, abortSignal }))
  )
    return;

  const resolvedDefaultWorkingDirectory =
    await resolveSandboxDefaultWorkingDirectory({
      sandbox: workspace,
      abortSignal,
    });

  const bootstrapWorkDir =
    workDir == null
      ? resolvedDefaultWorkingDirectory
      : joinSandboxPath({
          base: resolvedDefaultWorkingDirectory,
          path: workDir,
        });

  await ensureSandboxDirectory({
    workspace,
    workDir: bootstrapWorkDir,
    abortSignal,
  });
  await onBootstrap({ workspace, workDir: bootstrapWorkDir, abortSignal });
  if (bootstrapHash != null) {
    await writeOnBootstrapMarker({ workspace, bootstrapHash, abortSignal });
  }
}

export async function ensureSandboxDirectory({
  workspace,
  workDir,
  abortSignal,
}: {
  readonly workspace: SandboxWorkspace;
  readonly workDir: string;
  readonly abortSignal?: AbortSignal;
}): Promise<void> {
  const result = await runBoundedSandboxCommand({
    workspace,
    command: 'mkdir -p "$WORK_DIR"',
    env: { WORK_DIR: workDir },
    // The output is only used in the error message below.
    maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to create sandbox work directory ${workDir} (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
}

function joinSandboxPath({
  base,
  path,
}: {
  readonly base: string;
  readonly path: string;
}): string {
  return posix.join(base, path);
}
