import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';

const CANONICAL_FRAME = '__AI_SDK_CANONICAL_PATH_END__';

const RESOLVE_CANONICAL_PATH_SCRIPT = `
target=$1
if [ ! -e "$target" ]; then
  exit 2
fi
if command -v realpath >/dev/null 2>&1; then
  resolved=$(realpath "$target" 2>/dev/null) || exit 1
else
  resolved=$(readlink -f "$target" 2>/dev/null) || exit 1
fi
printf '%s%s' "$resolved" '${CANONICAL_FRAME}'
`;

/**
 * Validates and normalizes a relative POSIX path that must stay within
 * `workDir`.
 */
export function normalizeRelativeWorkDirPath(options: {
  /**
   * Caller-supplied relative POSIX path.
   */
  relativePath: string;

  /**
   * Label used in validation error messages.
   */
  optionName: string;
}): string {
  const { relativePath, optionName } = options;
  if (relativePath.length === 0) {
    throw new Error(`${optionName}: path must not be empty.`);
  }
  if (relativePath.includes('\0')) {
    throw new Error(`${optionName}: path must not contain NUL bytes.`);
  }
  if (relativePath.includes('\\')) {
    throw new Error(`${optionName}: path must use POSIX path separators.`);
  }
  if (posix.isAbsolute(relativePath)) {
    throw new Error(
      `${optionName}: path must be relative to workDir, received ${JSON.stringify(relativePath)}.`,
    );
  }
  const normalized = posix.normalize(relativePath).replace(/\/+$/, '');
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new Error(
      `${optionName}: path must stay inside workDir, received ${JSON.stringify(relativePath)}.`,
    );
  }
  return normalized === '' ? '.' : normalized;
}

/**
 * Resolves a path inside the sandbox to its canonical absolute POSIX path,
 * following all symlinks, or returns `null` if the target does not exist or
 * cannot be resolved.
 */
async function resolveCanonicalSandboxPath(options: {
  /**
   * Sandbox session whose default working directory is `workDir`.
   */
  sandboxSession: SandboxSession;

  /**
   * Relative or absolute path inside the sandbox.
   */
  targetPath: string;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string | null> {
  const { sandboxSession, targetPath, abortSignal } = options;
  const result = await sandboxSession.run({
    command: `sh -c ${shellQuote({ value: RESOLVE_CANONICAL_PATH_SCRIPT })} -- ${shellQuote({ value: targetPath })}`,
    abortSignal,
  });
  if (result.exitCode !== 0) {
    return null;
  }
  if (!result.stdout.endsWith(CANONICAL_FRAME)) {
    return null;
  }
  const canonical = result.stdout
    .slice(0, -CANONICAL_FRAME.length)
    .replace(/\r?\n$/, '');
  if (!posix.isAbsolute(canonical)) {
    return null;
  }
  return canonical === '/' ? '/' : canonical.replace(/\/+$/, '');
}

/**
 * Resolves the canonical absolute path of the sandbox session's `workDir`.
 */
export async function resolveCanonicalWorkDir(options: {
  /**
   * Sandbox session whose default working directory is `workDir`.
   */
  sandboxSession: SandboxSession;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string | null> {
  return resolveCanonicalSandboxPath({
    sandboxSession: options.sandboxSession,
    targetPath: '.',
    abortSignal: options.abortSignal,
  });
}

/**
 * Resolves a `workDir`-relative path inside the sandbox (following symlinks)
 * and returns its canonical absolute path only if it exists and stays within
 * `canonicalWorkDir`. Returns `null` otherwise.
 */
export async function resolveConfinedWorkDirPath(options: {
  /**
   * Sandbox session whose default working directory is `workDir`.
   */
  sandboxSession: SandboxSession;

  /**
   * Canonical absolute path of `workDir`.
   */
  canonicalWorkDir: string;

  /**
   * Normalized relative path within `workDir`.
   */
  relativePath: string;

  /**
   * Optional abort signal.
   */
  abortSignal?: AbortSignal;
}): Promise<string | null> {
  const { sandboxSession, canonicalWorkDir, relativePath, abortSignal } =
    options;
  const resolved = await resolveCanonicalSandboxPath({
    sandboxSession,
    targetPath: relativePath,
    abortSignal,
  });
  if (resolved == null) {
    return null;
  }
  if (
    !isWithinCanonicalRoot({
      canonicalRoot: canonicalWorkDir,
      canonicalPath: resolved,
    })
  ) {
    return null;
  }
  return resolved;
}

/**
 * Returns whether `canonicalPath` equals or is nested inside `canonicalRoot`.
 */
function isWithinCanonicalRoot(options: {
  /**
   * Canonical absolute root directory.
   */
  canonicalRoot: string;

  /**
   * Canonical absolute candidate path.
   */
  canonicalPath: string;
}): boolean {
  const { canonicalRoot, canonicalPath } = options;
  if (canonicalPath === canonicalRoot) {
    return true;
  }
  const prefix = canonicalRoot === '/' ? '/' : `${canonicalRoot}/`;
  return canonicalPath.startsWith(prefix);
}

/**
 * Quotes a string for safe single-quoted POSIX shell interpolation.
 */
function shellQuote(options: {
  /**
   * String value to quote.
   */
  value: string;
}): string {
  return `'${options.value.replace(/'/g, "'\\''")}'`;
}
