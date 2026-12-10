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
 * Escapes a single literal character for safe inclusion in a regular
 * expression.
 */
function escapeRegExpChar(char: string): string {
  return char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compiles a POSIX glob pattern into an anchored regular expression.
 *
 * Dotfiles are matched by `*` and `**`. Supports `*`, `**`, `?`, `[...]`
 * character classes, and `\` escapes for literal metacharacters.
 *
 * Every wildcard matches any character a POSIX file name may contain,
 * including line terminators: double-star segments use `[\s\S]` rather than
 * `.`, and `*` and `?` exclude only `/`.
 */
function compilePosixGlob(pattern: string): RegExp {
  let regex = '^';
  let i = 0;

  while (i < pattern.length) {
    if (pattern.startsWith('/**/', i)) {
      regex += '/(?:[\\s\\S]+/)?';
      i += 4;
      continue;
    }
    if (pattern.startsWith('**/', i)) {
      regex += '(?:[\\s\\S]+/)?';
      i += 3;
      continue;
    }
    if (pattern.startsWith('/**', i) && i + 3 === pattern.length) {
      regex += '/[\\s\\S]*';
      i += 3;
      continue;
    }
    if (pattern.startsWith('**', i)) {
      regex += '[\\s\\S]*';
      i += 2;
      continue;
    }

    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      regex += escapeRegExpChar(pattern[i + 1]);
      i += 2;
      continue;
    }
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

    regex += escapeRegExpChar(ch);
    i += 1;
  }

  regex += '$';
  return new RegExp(regex);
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
}): boolean {
  return compilePosixGlob(options.pattern).test(options.path);
}
