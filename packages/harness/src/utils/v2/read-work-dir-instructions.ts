import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import { runBoundedSandboxCommand } from '../run-sandbox-command';
import {
  decodeBase64Utf8,
  normalizeRelativeWorkDirPath,
  shellQuote,
  WORK_DIR_SHELL_PRELUDE,
} from './work-dir-path';

const DEFAULT_MAX_FILE_BYTES = 256 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 1 * 1024 * 1024;

function buildReadInstructionsScript(options: {
  maxFileBytes: number;
  maxTotalBytes: number;
}): string {
  return `${WORK_DIR_SHELL_PRELUDE}
MAX_FILE_BYTES=${options.maxFileBytes}
MAX_TOTAL_BYTES=${options.maxTotalBytes}
TOTAL_BYTES=0
for rel in "$@"; do
  [ -f "$rel" ] || continue
  canon=$(resolve_canon "$rel") || continue
  is_confined "$canon" || continue
  remaining=$((MAX_TOTAL_BYTES - TOTAL_BYTES))
  if [ "$remaining" -le 0 ]; then
    break
  fi
  file_limit=$MAX_FILE_BYTES
  if [ "$remaining" -lt "$file_limit" ]; then
    file_limit=$remaining
  fi
  raw_len=$(file_byte_size_bounded "$canon" "$file_limit") || continue
  if [ "$raw_len" -gt "$file_limit" ]; then
    continue
  fi
  encoded=$(encode_b64_file_bounded "$canon" "$file_limit") || continue
  TOTAL_BYTES=$((TOTAL_BYTES + raw_len))
  printf '%s\\t%s\\n' "$(encode_b64_str "$rel")" "$encoded"
done
`;
}

/**
 * Reads instruction files from the sandbox workspace's `workDir` in a single
 * batched sandbox command.
 *
 * Every entry in `filePaths` must be a relative POSIX path inside `workDir`.
 * Symlinks are followed and any file whose canonical target resolves outside
 * `workDir` is skipped. Missing files, non-regular files, or files exceeding
 * the byte budgets are omitted from the returned record.
 */
export async function readWorkDirInstructions(options: {
  /**
   * Sandbox workspace whose default working directory is the session `workDir`.
   */
  workspace: SandboxWorkspace;

  /**
   * Relative POSIX file paths within `workDir` to read (e.g. `['AGENTS.md']`).
   */
  filePaths: readonly string[];

  /**
   * Maximum bytes to read per instruction file. Defaults to 256 KiB.
   */
  maxFileBytes?: number;

  /**
   * Maximum total bytes to read across all instruction files. Defaults to 1 MiB.
   */
  maxTotalBytes?: number;

  /**
   * Optional abort signal for sandbox operations.
   */
  abortSignal?: AbortSignal;
}): Promise<Record<string, string>> {
  const {
    workspace,
    filePaths,
    maxFileBytes = DEFAULT_MAX_FILE_BYTES,
    maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES,
    abortSignal,
  } = options;
  const safeMaxFileBytes = Math.max(0, Math.floor(maxFileBytes));
  const safeMaxTotalBytes = Math.max(0, Math.floor(maxTotalBytes));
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
  const script = buildReadInstructionsScript({
    maxFileBytes: safeMaxFileBytes,
    maxTotalBytes: safeMaxTotalBytes,
  });
  const args = normalizedPaths
    .map(filePath => shellQuote({ value: filePath }))
    .join(' ');
  const maxOutputLength = Math.ceil(safeMaxTotalBytes / 3) * 4 + 64 * 1024;
  const result = await runBoundedSandboxCommand({
    workspace,
    command: `sh -c ${shellQuote({ value: script })} -- ${args}`,
    maxOutputLength,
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
    try {
      const relativePath = decodeBase64Utf8({ value: line.slice(0, tabIndex) });
      const content = decodeBase64Utf8({ value: line.slice(tabIndex + 1) });
      instructions[relativePath] = content;
    } catch {
      continue;
    }
  }
  return instructions;
}
