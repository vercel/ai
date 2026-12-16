import { posix } from 'node:path';
import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import type { HarnessV1Bootstrap } from '../../v1';
import { harnessStateDirectoryPath } from '../../utils/harness-state-directory-path';
import { runBoundedSandboxCommand } from '../../utils/run-sandbox-command';
import {
  MAX_DIAGNOSTIC_OUTPUT_LENGTH,
  sandboxOutputTruncationNote,
} from '../../utils/sandbox-output-limits';
import { sandboxPathExists } from '../../utils/sandbox-path-exists';

/**
 * Version of the bootstrap recipe shape itself. Bump to force every existing
 * snapshot/marker to be invalidated regardless of recipe content.
 */
export const BOOTSTRAP_SCHEMA_VERSION = 1;

/**
 * Deterministic 16-char hex identity derived from the recipe's content
 * (harness state directory, harnessId, bootstrapDir, file paths + contents,
 * commands, schema version). The sandbox's concrete HOME is unavailable until
 * creation, so the directory is hashed with a symbolic HOME prefix.
 * Two adapters with equivalent recipes produce the same identity; any
 * content change produces a different identity.
 *
 * Used by sandbox providers as part of the persistent sandbox name so
 * recipe changes automatically invalidate snapshots.
 */
export async function hashHarnessBootstrap(
  recipe: HarnessV1Bootstrap,
): Promise<string> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushString = (value: string) => {
    chunks.push(encoder.encode(value));
    chunks.push(encoder.encode('\0'));
  };

  pushString(harnessStateDirectoryPath({ sandboxHomeDir: '$HOME' }));
  pushString(recipe.harnessId);
  pushString(recipe.bootstrapDir);

  const sortedFiles = [...recipe.files].sort((a, b) =>
    a.path.localeCompare(b.path),
  );
  for (const file of sortedFiles) {
    pushString(file.path);
    pushString(file.content);
  }

  pushString(JSON.stringify(recipe.commands));
  pushString(String(BOOTSTRAP_SCHEMA_VERSION));

  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const buffer = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }

  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Absolute path of the marker file the framework writes after a recipe runs
 * successfully. Presence of this path inside the sandbox indicates the recipe
 * with the matching `identity` has already been applied.
 */
export function bootstrapMarkerPath({
  recipe,
  identity,
  stateDirectory,
}: {
  recipe: HarnessV1Bootstrap;
  identity: string;
  stateDirectory: string;
}): string {
  return posix.join(
    resolveBootstrapPath({
      path: recipe.bootstrapDir,
      stateDirectory,
    }),
    `.bootstrap-${identity}.ok`,
  );
}

/**
 * Apply a bootstrap recipe to a sandbox session idempotently. Checks the
 * marker file's existence without reading it; if it exists, returns
 * immediately. Otherwise creates the bootstrap directory, writes the recipe's
 * files, runs its commands sequentially, and writes the marker on success.
 *
 * Safe to call multiple times. For sandboxes that already contain the
 * recipe (resumed from snapshot, reused across sessions, or applied by
 * an earlier process) this is a single bounded existence probe.
 */
export async function applyBootstrapRecipe({
  workspace,
  recipe,
  identity,
  stateDirectory,
  abortSignal,
}: {
  workspace: SandboxWorkspace;
  recipe: HarnessV1Bootstrap;
  identity: string;
  stateDirectory: string;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const markerPath = bootstrapMarkerPath({
    recipe,
    identity,
    stateDirectory,
  });

  // The marker is sandbox-writable, so only probe for its existence instead of
  // loading its contents into the host.
  if (
    await sandboxPathExists({
      sandbox: workspace,
      path: markerPath,
      abortSignal,
    })
  ) {
    return;
  }

  const bootstrapDir = resolveBootstrapPath({
    path: recipe.bootstrapDir,
    stateDirectory,
  });
  const mkdirResult = await runBoundedSandboxCommand({
    workspace,
    command: 'mkdir -p "$BOOTSTRAP_DIR"',
    env: { BOOTSTRAP_DIR: bootstrapDir },
    // The output is only used in the error message below.
    maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    abortSignal,
  });
  if (mkdirResult.exitCode !== 0) {
    throw new Error(
      `Failed to create bootstrap directory for harness '${recipe.harnessId}' (exit ${mkdirResult.exitCode}): ${bootstrapDir}\n${mkdirResult.stderr || mkdirResult.stdout}${sandboxOutputTruncationNote(mkdirResult)}`,
    );
  }

  if (recipe.files.length > 0) {
    await workspace.writeFiles({
      files: recipe.files.map(file => ({
        path: resolveBootstrapPath({
          path: file.path,
          stateDirectory,
        }),
        content: file.content,
      })),
      abortSignal,
    });
  }

  for (const cmd of recipe.commands) {
    const result = await runBoundedSandboxCommand({
      workspace,
      command: cmd.command,
      workingDirectory: bootstrapDir,
      // Recipe commands can print a lot; keep only a bounded prefix for the
      // error message below.
      maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
      abortSignal,
    });
    if (result.exitCode !== 0) {
      throw new Error(
        `Bootstrap command failed for harness '${recipe.harnessId}' (exit ${result.exitCode}): ${cmd.command}\n${result.stderr || result.stdout}${sandboxOutputTruncationNote(result)}`,
      );
    }
  }

  await workspace.writeFiles({
    files: [{ path: markerPath, content: '' }],
    abortSignal,
  });
}

function resolveBootstrapPath({
  path,
  stateDirectory,
}: {
  path: string;
  stateDirectory: string;
}): string {
  return posix.isAbsolute(path) ? path : posix.resolve(stateDirectory, path);
}
