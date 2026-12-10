import { posix } from 'node:path';
import type { AbsoluteFilePathGlobPattern } from '../../harness-agent-settings';

/**
 * Normalizes a tool-supplied file path to an absolute POSIX path.
 *
 * Expands a leading `~` or `~/...` against `homeDir`, resolves relative paths
 * against `workDir`, and normalizes `.`, `..`, and repeated slashes. Returns
 * `undefined` when the path is empty, contains NUL or backslashes, or uses `~`
 * while `homeDir` is unavailable.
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
  return resolved.length > 1 && resolved.endsWith('/')
    ? resolved.slice(0, -1)
    : resolved;
}

/**
 * Expands a policy glob pattern (`/...`, `$WORKDIR/...`, or `$HOME/...`) into
 * an absolute POSIX glob pattern string.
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
    expanded = `${base}/${pattern.slice('$WORKDIR/'.length)}`;
  } else if (pattern.startsWith('$HOME/')) {
    if (homeDir == null) return undefined;
    const base = homeDir === '/' ? '' : homeDir.replace(/\/+$/, '');
    expanded = `${base}/${pattern.slice('$HOME/'.length)}`;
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
 * Escapes a literal string for safe inclusion in a regular expression.
 */
function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compiles a POSIX glob pattern into an anchored regular expression.
 *
 * Dotfiles are matched by `*` and `**`. Supports `*`, `**`, `?`, and `[...]`
 * character classes.
 */
function compilePosixGlob(options: {
  readonly pattern: string;
  readonly caseInsensitive?: boolean;
}): RegExp {
  const { pattern, caseInsensitive = false } = options;
  let regex = '^';
  let i = 0;

  while (i < pattern.length) {
    if (pattern.startsWith('/**/', i)) {
      regex += '/(?:.+/)?';
      i += 4;
      continue;
    }
    if (pattern.startsWith('**/', i)) {
      regex += '(?:.+/)?';
      i += 3;
      continue;
    }
    if (pattern.startsWith('/**', i) && i + 3 === pattern.length) {
      regex += '/.*';
      i += 3;
      continue;
    }
    if (pattern.startsWith('**', i)) {
      regex += '.*';
      i += 2;
      continue;
    }

    const ch = String.fromCodePoint(pattern.codePointAt(i)!);
    if (ch === '*') {
      regex += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      regex += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '[') {
      const closeIndex = pattern.indexOf(']', i + 1);
      if (closeIndex !== -1 && closeIndex > i + 1) {
        const inner = pattern.slice(i + 1, closeIndex);
        if (!inner.includes('/')) {
          const negated = inner.startsWith('!') || inner.startsWith('^');
          const body = (negated ? inner.slice(1) : inner).replace(
            /[\\[\]]/g,
            '\\$&',
          );
          regex += negated ? `[^/${body}]` : `[${body}]`;
          i = closeIndex + 1;
          continue;
        }
      }
      regex += '\\[';
      i += 1;
      continue;
    }

    const literal = caseInsensitive ? normalizeFoldedText(ch) : ch;
    regex += escapeRegExpLiteral(literal);
    i += ch.length;
  }

  regex += '$';
  return new RegExp(regex, caseInsensitive ? 'i' : undefined);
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
  return compilePosixGlob({ pattern, caseInsensitive }).test(candidate);
}
