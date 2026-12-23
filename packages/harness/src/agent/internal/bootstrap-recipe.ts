import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type { HarnessV1Bootstrap } from '../../v1';
import { harnessStateDirectoryPath } from '../../utils/harness-state-directory-path';
import {
  MAX_DIAGNOSTIC_OUTPUT_LENGTH,
  sandboxOutputTruncationNote,
} from '../../utils/sandbox-output-limits';
import { sandboxPathExists } from '../../utils/sandbox-path-exists';

/**
 * Maximum UTF-8 byte length of a single inlined bootstrap shell command.
 * Kept well below Linux `MAX_ARG_STRLEN` (128 KiB) so large bundled bridge
 * assets or lockfiles fall back to `writeTextFile` instead of failing with
 * `E2BIG`.
 */
const MAX_INLINE_COMMAND_BYTES = 64 * 1024;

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

  const resolvedFiles = recipe.files.map(file => ({
    path: resolveBootstrapPath({
      path: file.path,
      stateDirectory,
    }),
    content: file.content,
  }));
  const commands = recipe.commands.map(cmd => cmd.command);
  const hasNulFile = resolvedFiles.some(file => file.content.includes('\0'));

  if (!hasNulFile) {
    const inlined = buildBootstrapCommand({
      bootstrapDir,
      markerPath,
      files: resolvedFiles,
      commands,
      includeMarkerCheck: true,
    });
    if (
      new TextEncoder().encode(inlined.command).byteLength <=
      MAX_INLINE_COMMAND_BYTES
    ) {
      const result = await session.run({
        command: inlined.command,
        env: inlined.env,
        // Recipe commands can print a lot; keep only a bounded prefix for the
        // error message below.
        maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
        abortSignal,
      });
      if (result.exitCode !== 0) {
        throw formatBootstrapFailure({
          harnessId: recipe.harnessId,
          commands,
          result,
        });
      }
      return;
    }
  }

  /*
   * Fallback for recipes whose files contain NUL bytes or whose inlined script
   * exceeds the shell argument budget: probe the marker, create directories,
   * transfer deduplicated files (last-entry-wins) via `writeTextFile` in
   * parallel, then run commands (combined if within budget, otherwise one by
   * one) and write the marker.
   */
  if (
    await sandboxPathExists({ sandbox: session, path: markerPath, abortSignal })
  ) {
    return;
  }

  const deduplicatedFiles = Array.from(
    new Map(resolvedFiles.map(file => [file.path, file])).values(),
  );
  const dirsToCreate = Array.from(
    new Set([
      bootstrapDir,
      ...deduplicatedFiles.map(file => posix.dirname(file.path)),
    ]),
  );
  const dirEnv: Record<string, string> = Object.create(null);
  const dirArgs: string[] = [];
  for (let i = 0; i < dirsToCreate.length; i++) {
    const varName = `BOOTSTRAP_DIR_${i}`;
    dirEnv[varName] = dirsToCreate[i];
    dirArgs.push(`"$${varName}"`);
  }
  const mkdirResult = await session.run({
    command: `mkdir -p ${dirArgs.join(' ')}`,
    env: dirEnv,
    maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    abortSignal,
  });
  if (mkdirResult.exitCode !== 0) {
    throw new Error(
      `Failed to create bootstrap directory for harness '${recipe.harnessId}' (exit ${mkdirResult.exitCode}): ${bootstrapDir}\n${mkdirResult.stderr || mkdirResult.stdout}${sandboxOutputTruncationNote(mkdirResult)}`,
    );
  }

  await Promise.all(
    deduplicatedFiles.map(file =>
      session.writeTextFile({
        path: file.path,
        content: file.content,
        abortSignal,
      }),
    ),
  );

  const runCommands = buildBootstrapCommand({
    bootstrapDir,
    markerPath,
    files: [],
    commands,
    includeMarkerCheck: false,
  });
  if (
    new TextEncoder().encode(runCommands.command).byteLength <=
    MAX_INLINE_COMMAND_BYTES
  ) {
    const result = await session.run({
      command: runCommands.command,
      env: runCommands.env,
      maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
      abortSignal,
    });
    if (result.exitCode !== 0) {
      throw formatBootstrapFailure({
        harnessId: recipe.harnessId,
        commands,
        result,
      });
    }
    return;
  }

  for (const cmd of commands) {
    const result = await session.run({
      command: cmd,
      workingDirectory: bootstrapDir,
      maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
      abortSignal,
    });
    if (result.exitCode !== 0) {
      throw new Error(
        `Bootstrap command failed for harness '${recipe.harnessId}' (exit ${result.exitCode}): ${cmd}\n${result.stderr || result.stdout}${sandboxOutputTruncationNote(result)}`,
      );
    }
  }

  await session.writeTextFile({
    path: markerPath,
    content: '',
    abortSignal,
  });
}

const FAILED_CMD_PREFIX = '__AI_SDK_BOOTSTRAP_FAILED_CMD__=';

/**
 * Formats a non-zero exit from a combined bootstrap shell command, identifying
 * the specific failing recipe command when emitted by the command wrapper.
 */
function formatBootstrapFailure(options: {
  harnessId: string;
  commands: ReadonlyArray<string>;
  result: {
    exitCode: number;
    stdout: string;
    stderr: string;
    stdoutLength?: number;
    stderrLength?: number;
  };
}): Error {
  const { harnessId, commands, result } = options;
  const rawOutput = result.stderr || result.stdout;
  if (rawOutput.startsWith(FAILED_CMD_PREFIX)) {
    const newlineIndex = rawOutput.indexOf('\n');
    const indexStr =
      newlineIndex === -1
        ? rawOutput.slice(FAILED_CMD_PREFIX.length)
        : rawOutput.slice(FAILED_CMD_PREFIX.length, newlineIndex);
    const failedIndex = Number.parseInt(indexStr, 10);
    const body = newlineIndex === -1 ? '' : rawOutput.slice(newlineIndex + 1);
    const failedCmd = Number.isInteger(failedIndex)
      ? commands[failedIndex]
      : undefined;
    if (failedCmd != null) {
      return new Error(
        `Bootstrap command failed for harness '${harnessId}' (exit ${result.exitCode}): ${failedCmd}\n${body}${sandboxOutputTruncationNote(result)}`,
      );
    }
  }
  return new Error(
    `Bootstrap failed for harness '${harnessId}' (exit ${result.exitCode}):\n${rawOutput}${sandboxOutputTruncationNote(result)}`,
  );
}

/**
 * Escapes a string for safe inclusion inside POSIX single quotes (`'...'`).
 */
function escapePosixSingleQuotes(value: string): string {
  return value.replace(/'/g, "'\\''");
}

/**
 * Builds a single POSIX shell script and environment map that idempotently
 * checks the bootstrap marker (when enabled), creates directories, writes
 * recipe files, runs each command in a subshell from `$BOOTSTRAP_DIR` with
 * isolated output and `set +e`, and creates the marker on success.
 */
function buildBootstrapCommand(options: {
  bootstrapDir: string;
  markerPath: string;
  files: ReadonlyArray<{ path: string; content: string }>;
  commands: ReadonlyArray<string>;
  includeMarkerCheck: boolean;
}): { command: string; env: Record<string, string> } {
  const { bootstrapDir, markerPath, files, commands, includeMarkerCheck } =
    options;
  const env: Record<string, string> = Object.assign(Object.create(null), {
    BOOTSTRAP_DIR: bootstrapDir,
    BOOTSTRAP_MARKER: markerPath,
  });
  const lines: string[] = ['set -e'];
  if (includeMarkerCheck) {
    lines.push(
      'if test -e "$BOOTSTRAP_MARKER"; then exit 0; else _rc=$?; [ "$_rc" -eq 1 ] || exit "$_rc"; fi',
    );
  }
  lines.push('mkdir -p "$BOOTSTRAP_DIR"');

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

  if (commands.length > 0) {
    env.BOOTSTRAP_CMD_OUT = `${markerPath}.out`;
    for (let i = 0; i < commands.length; i++) {
      const cmd = commands[i];
      lines.push(
        'set +e',
        `(\n:\n${cmd}\n) > "$BOOTSTRAP_CMD_OUT" 2>&1`,
        '_rc=$?',
        'if [ "$_rc" -ne 0 ]; then',
        `  printf '${FAILED_CMD_PREFIX}%d\\n' ${i} >&2`,
        '  cat "$BOOTSTRAP_CMD_OUT" >&2',
        '  rm -f "$BOOTSTRAP_CMD_OUT"',
        '  exit "$_rc"',
        'fi',
        'rm -f "$BOOTSTRAP_CMD_OUT"',
        'set -e',
      );
    }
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
