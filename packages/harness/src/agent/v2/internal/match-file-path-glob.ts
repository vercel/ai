import { posix } from 'node:path';
import { createGlobMatcher } from '../../../utils/v2/glob-matcher';
import type { AbsoluteFilePathGlobPattern } from '../../harness-agent-settings';

export const MAX_TOOL_FILE_PATH_LENGTH = 8192;
export const MAX_FILE_PATH_RULE_PATTERN_LENGTH = 4096;
const MAX_EXPANDED_GLOB_PATTERN_LENGTH = MAX_TOOL_FILE_PATH_LENGTH * 2;
const MAX_EXPANDED_GLOB_SEGMENTS = 256;
const MAX_GLOB_MATCH_STEPS = 4_000_000;

/**
 * Normalizes a tool-supplied file path to an absolute POSIX path.
 *
 * Expands a leading `~` or `~/...` against `homeDir`, resolves relative paths
 * against `workDir`, and normalizes `.`, `..`, and repeated slashes. Returns
 * `undefined` when the path is empty, exceeds `MAX_TOOL_FILE_PATH_LENGTH`,
 * contains NUL or backslashes, or uses `~` while `homeDir` is unavailable.
 */
export function normalizeToolFilePath(options: {
  /**
   * Raw file path extracted from a built-in tool call.
   */
  filePath: string;

  /**
   * Absolute POSIX path of the session's work directory.
   */
  workDir: string;

  /**
   * Absolute POSIX path of the sandbox user's home directory, if known.
   */
  homeDir?: string;
}): string | undefined {
  const { filePath, workDir, homeDir } = options;
  if (
    filePath.length === 0 ||
    filePath.length > MAX_TOOL_FILE_PATH_LENGTH ||
    filePath.includes('\0') ||
    filePath.includes('\\')
  ) {
    return undefined;
  }

  let expanded = filePath;
  if (expanded === '~') {
    if (homeDir == null) return undefined;
    expanded = homeDir;
  } else if (expanded.startsWith('~/')) {
    if (homeDir == null) return undefined;
    expanded = posix.join(homeDir, expanded.slice(2));
  }

  const resolved = posix.resolve(workDir, expanded);
  const normalized =
    resolved.length > 1 && resolved.endsWith('/')
      ? resolved.slice(0, -1)
      : resolved;
  return normalized.length > MAX_TOOL_FILE_PATH_LENGTH ? undefined : normalized;
}

/**
 * Escapes every glob metacharacter in a literal path so that
 * `compilePosixGlob()` matches the value verbatim.
 *
 * Paths that are inserted into a policy glob pattern (the `$WORKDIR` and
 * `$HOME` roots) are literal directory names, not glob syntax: a root such as
 * `/workspace/[app]` must not be parsed as a character class, and a root
 * containing `*` or `?` must not act as a wildcard.
 */
function escapeGlobLiteral(value: string): string {
  return value.replace(/[\\*?[\]]/g, '\\$&');
}

/**
 * Expands a policy glob pattern (`/...`, `$WORKDIR/...`, or `$HOME/...`) into
 * an absolute POSIX glob pattern string.
 *
 * The `$WORKDIR` and `$HOME` roots are escaped so that glob metacharacters in
 * a directory name match literally.
 *
 * Returns `undefined` when `$HOME/...` is used and `homeDir` is unavailable.
 */
export function expandPolicyGlobPattern(options: {
  /**
   * Validated absolute glob pattern from a `FilePathRule`.
   */
  pattern: AbsoluteFilePathGlobPattern;

  /**
   * Absolute POSIX path of the session's work directory.
   */
  workDir: string;

  /**
   * Absolute POSIX path of the sandbox user's home directory, if known.
   */
  homeDir?: string;
}): string | undefined {
  const { pattern, workDir, homeDir } = options;
  let expanded: string;

  if (pattern.startsWith('$WORKDIR/')) {
    const base = workDir === '/' ? '' : workDir.replace(/\/+$/, '');
    expanded = `${escapeGlobLiteral(base)}/${pattern.slice('$WORKDIR/'.length)}`;
  } else if (pattern.startsWith('$HOME/')) {
    if (homeDir == null) return undefined;
    const base = homeDir === '/' ? '' : homeDir.replace(/\/+$/, '');
    expanded = `${escapeGlobLiteral(base)}/${pattern.slice('$HOME/'.length)}`;
  } else {
    expanded = pattern;
  }

  return expanded.replace(/\/{2,}/g, '/');
}

/**
 * Normalizes a POSIX path or literal glob fragment for case-insensitive
 * matching across case-insensitive and Unicode-normalizing filesystems.
 */
function normalizeFoldedText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKC');
}

/**
 * Returns whether an absolute POSIX path matches an expanded POSIX glob
 * pattern (with dotfile matching enabled).
 */
export function matchPosixGlob(options: {
  /**
   * Normalized absolute POSIX path.
   */
  path: string;

  /**
   * Expanded absolute POSIX glob pattern.
   */
  pattern: string;

  /**
   * When `true`, matches using Unicode NFKC + case folding so case variants
   * cannot bypass restrictive rules on case-insensitive filesystems.
   */
  caseInsensitive?: boolean;
}): boolean {
  const { path, pattern, caseInsensitive = false } = options;
  const candidate = caseInsensitive ? normalizeFoldedText(path) : path;
  const effectivePattern = caseInsensitive
    ? normalizeFoldedText(pattern)
    : pattern;

  if (effectivePattern === '/') {
    return candidate === '/';
  }

  const matcher = createGlobMatcher({
    pattern: effectivePattern,
    backslashEscapes: true,
    maxPatternLength: MAX_EXPANDED_GLOB_PATTERN_LENGTH,
    maxSegments: MAX_EXPANDED_GLOB_SEGMENTS,
    maxSteps: MAX_GLOB_MATCH_STEPS,
  });
  return matcher.match({ path: candidate });
}
