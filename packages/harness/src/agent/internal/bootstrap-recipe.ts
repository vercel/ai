import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type { HarnessV1Bootstrap } from '../../v1';
import { harnessStateDirectoryPath } from '../../utils/harness-state-directory-path';
import {
  MAX_DIAGNOSTIC_OUTPUT_LENGTH,
  sandboxOutputTruncationNote,
} from '../../utils/sandbox-output-limits';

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
 * Apply a bootstrap recipe to a sandbox session idempotently in a single shell
 * command. Checks the marker file's existence without reading it; if it exists,
 * exits immediately with 0. Otherwise creates the bootstrap directory, writes
 * the recipe's files, runs its commands sequentially from the bootstrap
 * directory, and writes the marker on success.
 *
 * Safe to call multiple times. For sandboxes that already contain the
 * recipe (resumed from snapshot, reused across sessions, or applied by
 * an earlier process) this is a single bounded existence probe.
 */
export async function applyBootstrapRecipe({
  session,
  recipe,
  identity,
  stateDirectory,
  abortSignal,
}: {
  session: SandboxSession;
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
  const bootstrapDir = resolveBootstrapPath({
    path: recipe.bootstrapDir,
    stateDirectory,
  });

  const { command, env } = buildBootstrapCommand({
    bootstrapDir,
    markerPath,
    files: recipe.files.map(file => ({
      path: resolveBootstrapPath({
        path: file.path,
        stateDirectory,
      }),
      content: file.content,
    })),
    commands: recipe.commands.map(cmd => cmd.command),
  });

  const result = await session.run({
    command,
    env,
    // Recipe commands can print a lot; keep only a bounded prefix for the
    // error message below.
    maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Bootstrap failed for harness '${recipe.harnessId}' (exit ${result.exitCode}):\n${result.stderr || result.stdout}${sandboxOutputTruncationNote(result)}`,
    );
  }
}

/**
 * Escapes a string for safe inclusion inside POSIX single quotes (`'...'`).
 */
function escapePosixSingleQuotes(value: string): string {
  return value.replace(/'/g, "'\\''");
}

/**
 * Builds a single POSIX shell script and environment map that idempotently
 * checks the bootstrap marker, creates directories, writes recipe files, runs
 * each command in a subshell from `$BOOTSTRAP_DIR`, and creates the marker on
 * success.
 */
function buildBootstrapCommand(options: {
  bootstrapDir: string;
  markerPath: string;
  files: ReadonlyArray<{ path: string; content: string }>;
  commands: ReadonlyArray<string>;
}): { command: string; env: Record<string, string> } {
  const { bootstrapDir, markerPath, files, commands } = options;
  const env: Record<string, string> = Object.assign(Object.create(null), {
    BOOTSTRAP_DIR: bootstrapDir,
    BOOTSTRAP_MARKER: markerPath,
  });
  const lines: string[] = [
    'set -e',
    'if test -e "$BOOTSTRAP_MARKER"; then exit 0; else _rc=$?; [ "$_rc" -eq 1 ] || exit "$_rc"; fi',
    'mkdir -p "$BOOTSTRAP_DIR"',
  ];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const pathVar = `BOOTSTRAP_FILE_PATH_${i}`;
    env[pathVar] = file.path;
    const parentDir = posix.dirname(file.path);
    if (parentDir !== bootstrapDir) {
      const dirVar = `BOOTSTRAP_FILE_DIR_${i}`;
      env[dirVar] = parentDir;
      lines.push(`mkdir -p "$${dirVar}"`);
    }
    lines.push(
      `printf '%s' '${escapePosixSingleQuotes(file.content)}' > "$${pathVar}"`,
    );
  }

  lines.push('cd "$BOOTSTRAP_DIR"');

  for (const cmd of commands) {
    lines.push(`(\n${cmd}\n)`);
  }

  lines.push(': > "$BOOTSTRAP_MARKER"');

  return {
    command: lines.join('\n'),
    env,
  };
}

/**
 * Resolves a bootstrap recipe path against `stateDirectory` when relative.
 */
function resolveBootstrapPath({
  path,
  stateDirectory,
}: {
  path: string;
  stateDirectory: string;
}): string {
  return posix.isAbsolute(path) ? path : posix.resolve(stateDirectory, path);
}
