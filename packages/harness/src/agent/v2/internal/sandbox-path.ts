import { posix, win32 } from 'node:path';

const WINDOWS_DRIVE_ABSOLUTE_PATTERN = /^[a-zA-Z]:[\\/]/;
const WINDOWS_DRIVE_RELATIVE_PATTERN = /^[a-zA-Z]:(?![\\/])/;
const WINDOWS_ROOT_RELATIVE_PATTERN = /^[\\/](?![\\/])/;
const WINDOWS_UNC_PATTERN = /^(?:\\\\|\/\/)/;

/**
 * Returns whether `value` is a Windows drive-rooted absolute path such as
 * `D:\work` or `d:/work`.
 */
function isWindowsDrivePath(value: string): boolean {
  return WINDOWS_DRIVE_ABSOLUTE_PATTERN.test(value);
}

/**
 * Returns whether `value` is a Windows drive-relative (`D:foo`), root-relative
 * without a drive (`\foo` or `/foo`), or UNC (`\\server\share`) path.
 */
function isAmbiguousWindowsPath(value: string): boolean {
  return (
    WINDOWS_DRIVE_RELATIVE_PATTERN.test(value) ||
    WINDOWS_ROOT_RELATIVE_PATTERN.test(value) ||
    WINDOWS_UNC_PATTERN.test(value)
  );
}

/**
 * Returns whether a Windows path contains NTFS/Win32 aliasing syntax that is
 * illegal in ordinary Windows filenames: colons beyond a leading drive
 * designator (NTFS alternate data streams such as `AGENTS.md::$DATA`), or
 * trailing dots/spaces on a non-`.`/`..` path segment (silently stripped by
 * Win32 APIs, such as `AGENTS.md.` or `AGENTS.md `).
 */
function hasUnsafeWindowsPathSyntax(value: string): boolean {
  const afterDrive = isWindowsDrivePath(value) ? value.slice(2) : value;
  if (afterDrive.includes(':')) {
    return true;
  }
  for (const segment of afterDrive.split(/[\\/]/)) {
    if (
      segment.length > 0 &&
      segment !== '.' &&
      segment !== '..' &&
      /[ .]$/.test(segment)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Returns whether `value` is an absolute POSIX or Windows drive-rooted sandbox
 * path.
 */
export function isAbsoluteSandboxPath(value: string): boolean {
  return posix.isAbsolute(value) || isWindowsDrivePath(value);
}

/**
 * Returns whether `path` is an absolute path matching the path flavor of
 * `root` (Windows drive-rooted when `root` is Windows drive-rooted; POSIX
 * `/`-rooted when `root` is POSIX).
 */
export function isAbsolutePathForRoot(options: {
  /**
   * Candidate path to inspect.
   */
  path: string;

  /**
   * Absolute sandbox root path determining the sandbox's path flavor.
   */
  root: string;
}): boolean {
  return isWindowsDrivePath(options.root)
    ? isWindowsDrivePath(options.path)
    : posix.isAbsolute(options.path);
}

/**
 * Returns whether `value` is a valid sandbox home directory path.
 */
export function isValidSandboxHomePath(value: string): boolean {
  return (
    isAbsoluteSandboxPath(value) &&
    !value.includes('\0') &&
    (isWindowsDrivePath(value) || !value.includes('\\'))
  );
}

/**
 * Normalizes a sandbox root path (`cwd`, `home`, or `workDir`) by stripping
 * trailing separators while preserving root paths (`/` or `D:\` / `D:/`).
 * Returns `undefined` if `value` is empty, contains NUL, or is not absolute.
 */
export function normalizeSandboxRootPath(value: string): string | undefined {
  if (value.length === 0 || value.includes('\0')) {
    return undefined;
  }
  if (isWindowsDrivePath(value)) {
    const trimmed = value.replace(/[\\/]+$/, '');
    return trimmed.length === 2 ? `${trimmed}${value[2]}` : trimmed;
  }
  if (posix.isAbsolute(value)) {
    return value === '/' ? '/' : value.replace(/\/+$/, '');
  }
  return undefined;
}

/**
 * Returns the parent directory of an absolute POSIX or Windows drive-rooted
 * sandbox path.
 */
export function dirnameSandboxPath(value: string): string {
  return isWindowsDrivePath(value)
    ? win32.dirname(value)
    : posix.dirname(value);
}

/**
 * Joins path segments onto an absolute POSIX or Windows drive-rooted base path.
 */
export function joinSandboxPath(options: {
  /**
   * Absolute POSIX or Windows drive-rooted base path.
   */
  base: string;

  /**
   * Relative segments to join onto `base`.
   */
  paths: ReadonlyArray<string>;
}): string {
  if (isWindowsDrivePath(options.base)) {
    return win32.join(options.base, ...options.paths);
  }
  return posix.join(options.base, ...options.paths);
}

/**
 * Normalizes an absolute POSIX or Windows drive-rooted path into a slash-rooted
 * canonical form used by policy glob matching (`/...` for POSIX, `/d:/...` for
 * Windows) so universal slash-rooted rules such as `/**\/AGENTS.md` apply
 * consistently across both path flavors.
 */
export function toCanonicalSandboxMatchPath(value: string): string {
  if (!isWindowsDrivePath(value)) {
    return value.length > 1 && value.endsWith('/')
      ? value.replace(/\/+$/, '')
      : value;
  }
  const slashed = value.replaceAll('\\', '/');
  const lowerDrive = `/${slashed[0].toLowerCase()}${slashed.slice(1)}`;
  return lowerDrive.length > 4 && lowerDrive.endsWith('/')
    ? lowerDrive.replace(/\/+$/, '')
    : lowerDrive;
}

/**
 * Validates and normalizes a canonicalized absolute sandbox path returned from
 * a sandbox probe, returning `undefined` if it is malformed or uses unsafe
 * platform alias syntax.
 */
export function normalizeCanonicalSandboxPath(
  value: string,
): string | undefined {
  if (value.includes('\0') || !isAbsoluteSandboxPath(value)) {
    return undefined;
  }
  if (isWindowsDrivePath(value) && hasUnsafeWindowsPathSyntax(value)) {
    return undefined;
  }
  return toCanonicalSandboxMatchPath(value);
}

/**
 * Throws if `path` uses syntax unsupported by `createScopedSandboxSession` for
 * `workDir` (home-relative `~` paths, or Windows alias syntax such as NTFS
 * streams and trailing dots/spaces).
 */
export function assertSupportedScopedSandboxPath(options: {
  /**
   * Absolute work directory of the scoped sandbox session.
   */
  workDir: string;

  /**
   * Caller-supplied target path.
   */
  path: string;
}): void {
  const { workDir, path } = options;
  if (path === '~' || path.startsWith('~/') || path.startsWith('~\\')) {
    throw new Error(
      `Scoped sandbox session does not support home-relative paths: '${path}'. ` +
        'Use a path relative to the workspace or an absolute path instead.',
    );
  }
  if (
    isWindowsDrivePath(workDir) &&
    (isAmbiguousWindowsPath(path) || hasUnsafeWindowsPathSyntax(path))
  ) {
    throw new Error(
      `Scoped sandbox session does not support unsupported Windows path syntax: '${path}'.`,
    );
  }
}

/**
 * Returns whether a raw target path is acceptable to pass to sandbox
 * canonicalization for the given `workDir`.
 */
export function isCanonicalizableTargetPath(options: {
  /**
   * Target path to inspect.
   */
  target: string;

  /**
   * Session work directory.
   */
  workDir: string;
}): boolean {
  const { target, workDir } = options;
  if (target.length === 0 || target.includes('\0')) return false;
  if (isWindowsDrivePath(workDir)) {
    return !hasUnsafeWindowsPathSyntax(target);
  }
  return !target.includes('\\');
}

/**
 * Expands a raw tool file path to an absolute sandbox path (optionally
 * collapsing `.` and `..` segments for lexical matching). Uses Windows path
 * semantics only when `workDir` is Windows drive-rooted, and preserves strict
 * POSIX backslash rejection otherwise.
 */
export function resolveSandboxToolFilePath(options: {
  /**
   * Raw file path extracted from a built-in tool call.
   */
  filePath: string;

  /**
   * Absolute work directory of the session.
   */
  workDir: string;

  /**
   * Absolute home directory of the sandbox user, if known.
   */
  homeDir?: string;

  /**
   * Maximum allowed path length.
   */
  maxLength: number;

  /**
   * When `true`, collapses `.` and `..` segments and returns the canonical
   * match path; when `false`, preserves uncollapsed segments for symlink
   * resolution inside the sandbox.
   */
  collapse: boolean;
}): string | undefined {
  const { filePath, workDir, homeDir, maxLength, collapse } = options;
  if (
    filePath.length === 0 ||
    filePath.length > maxLength ||
    filePath.includes('\0')
  ) {
    return undefined;
  }

  if (filePath.startsWith('~\\')) {
    return undefined;
  }
  if (filePath === '~') {
    if (homeDir == null) return undefined;
    const result = collapse ? toCanonicalSandboxMatchPath(homeDir) : homeDir;
    return result.length > maxLength ? undefined : result;
  }
  if (filePath.startsWith('~/')) {
    if (homeDir == null) return undefined;
    const rest = filePath.slice(2);
    if (isWindowsDrivePath(homeDir)) {
      if (hasUnsafeWindowsPathSyntax(rest)) return undefined;
      if (!collapse) {
        return `${homeDir.replace(/[\\/]+$/, '')}/${rest.replaceAll('\\', '/')}`;
      }
      const resolved = win32.resolve(win32.join(homeDir, rest));
      if (!isWindowsDrivePath(resolved)) return undefined;
      const normalized = toCanonicalSandboxMatchPath(resolved);
      return normalized.length > maxLength ? undefined : normalized;
    }
    if (rest.includes('\\')) return undefined;
    if (!collapse) {
      const base = homeDir.endsWith('/') ? homeDir.slice(0, -1) : homeDir;
      return `${base}/${rest}`;
    }
    const resolved = posix.resolve(posix.join(homeDir, rest));
    const normalized = toCanonicalSandboxMatchPath(resolved);
    return normalized.length > maxLength ? undefined : normalized;
  }

  if (isWindowsDrivePath(workDir)) {
    if (
      isAmbiguousWindowsPath(filePath) ||
      hasUnsafeWindowsPathSyntax(filePath)
    ) {
      return undefined;
    }
    if (!collapse) {
      if (isWindowsDrivePath(filePath)) {
        return filePath.replaceAll('\\', '/');
      }
      return `${workDir.replace(/[\\/]+$/, '')}/${filePath.replaceAll('\\', '/')}`;
    }

    const resolved = win32.resolve(workDir, filePath);
    if (!isWindowsDrivePath(resolved)) return undefined;
    const normalized = toCanonicalSandboxMatchPath(resolved);
    return normalized.length > maxLength ? undefined : normalized;
  }

  if (filePath.includes('\\')) {
    return undefined;
  }

  if (!collapse) {
    if (filePath.startsWith('/')) return filePath;
    const base = workDir.endsWith('/') ? workDir.slice(0, -1) : workDir;
    return `${base}/${filePath}`;
  }

  const resolved = posix.resolve(workDir, filePath);
  const normalized = toCanonicalSandboxMatchPath(resolved);
  return normalized.length > maxLength ? undefined : normalized;
}
