import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import {
  decodeBase64Utf8,
  normalizeRelativeWorkDirPath,
  shellQuote,
  WORK_DIR_SHELL_PRELUDE,
} from './work-dir-path';

/*
 * Batched shell script used to resolve symlinks, enforce `workDir` confinement,
 * and read all requested instruction files in a single sandbox round-trip.
 * This exists because `Experimental_SandboxSession` does not yet support
 * batch-reading files (nor symlink-target inspection) natively.
 *
 * TODO: Migrate to native batch file reading once `Experimental_SandboxSession`
 * supports it.
 */
const READ_INSTRUCTIONS_SCRIPT = `${WORK_DIR_SHELL_PRELUDE}
for rel in "$@"; do
  [ -f "$rel" ] || continue
  canon=$(resolve_canon "$rel") || continue
  is_confined "$canon" || continue
  printf '%s\\t%s\\n' "$(encode_b64_str "$rel")" "$(encode_b64_file "$canon")"
done
`;

/**
 * Reads instruction files from the sandbox session's `workDir` in a single
 * batched sandbox command.
 *
 * Every entry in `filePaths` must be a relative POSIX path inside `workDir`.
 * Symlinks are followed and any file whose canonical target resolves outside
 * `workDir` is skipped. Missing files or non-regular files are omitted from
 * the returned record.
 */
export async function readWorkDirInstructions(options: {
  /**
   * Sandbox session whose default working directory is the session `workDir`.
   */
  sandboxSession: SandboxSession;

  /**
   * Relative POSIX file paths within `workDir` to read (e.g. `['AGENTS.md']`).
   */
  filePaths: readonly string[];

  /**
   * Optional abort signal for sandbox operations.
   */
  abortSignal?: AbortSignal;
}): Promise<Record<string, string>> {
  const { sandboxSession, filePaths, abortSignal } = options;
  const normalizedPaths = filePaths.map(filePath =>
    normalizeRelativeWorkDirPath({
      relativePath: filePath,
      optionName: 'readWorkDirInstructions',
    }),
  );
  if (normalizedPaths.length === 0) {
    return {};
  }

  abortSignal?.throwIfAborted();
  const args = normalizedPaths
    .map(filePath => shellQuote({ value: filePath }))
    .join(' ');
  const result = await sandboxSession.run({
    command: `sh -c ${shellQuote({ value: READ_INSTRUCTIONS_SCRIPT })} -- ${args}`,
    abortSignal,
  });
  if (result.exitCode !== 0 || result.stdout.length === 0) {
    return {};
  }

  const instructions: Record<string, string> = {};
  for (const line of result.stdout.split('\n')) {
    if (line.length === 0) continue;
    const tabIndex = line.indexOf('\t');
    if (tabIndex === -1) continue;
    const relativePath = decodeBase64Utf8({ value: line.slice(0, tabIndex) });
    const content = decodeBase64Utf8({ value: line.slice(tabIndex + 1) });
    instructions[relativePath] = content;
  }
  return instructions;
}
