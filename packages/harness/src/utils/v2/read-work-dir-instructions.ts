import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import {
  normalizeRelativeWorkDirPath,
  resolveCanonicalWorkDir,
  resolveConfinedWorkDirPath,
} from './work-dir-path';

/**
 * Reads instruction files from the sandbox session's `workDir`.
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
  const canonicalWorkDir = await resolveCanonicalWorkDir({
    sandboxSession,
    abortSignal,
  });
  if (canonicalWorkDir == null) {
    return {};
  }

  const instructions: Record<string, string> = {};
  for (const relativePath of normalizedPaths) {
    abortSignal?.throwIfAborted();
    const canonicalPath = await resolveConfinedWorkDirPath({
      sandboxSession,
      canonicalWorkDir,
      relativePath,
      abortSignal,
    });
    if (canonicalPath == null) {
      continue;
    }
    const stat = await sandboxSession.stat({
      path: canonicalPath,
      abortSignal,
    });
    if (stat?.type !== 'file') {
      continue;
    }
    const content = await sandboxSession.readTextFile({
      path: canonicalPath,
      abortSignal,
    });
    if (content != null) {
      instructions[relativePath] = content;
    }
  }
  return instructions;
}
