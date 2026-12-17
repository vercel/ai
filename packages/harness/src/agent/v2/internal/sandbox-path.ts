import { posix, win32 } from 'node:path';

const WINDOWS_DRIVE_ABSOLUTE_PATTERN = /^[a-zA-Z]:[\\/]/;
const WINDOWS_DRIVE_RELATIVE_PATTERN = /^[a-zA-Z]:(?![\\/])/;
const WINDOWS_ROOT_RELATIVE_PATTERN = /^[\\/](?![\\/])/;
const WINDOWS_UNC_PATTERN = /^(?:\\\\|\/\/)/;
const MSYS_DRIVE_PATH_PATTERN = /^\/[a-zA-Z](?:\/|$)/;

/**
 * Returns whether `value` is a Windows drive-rooted absolute path such as
 * `D:\work` or `d:/work`.
 */
function isWindowsDrivePath(value: string): boolean {
  return WINDOWS_DRIVE_ABSOLUTE_PATTERN.test(value);
}

/**
 * Returns whether `value` is an MSYS2 / Git Bash drive path such as `/d/work`
 * or `/d`.
 */
function isMsysDrivePath(value: string): boolean {
  return MSYS_DRIVE_PATH_PATTERN.test(value);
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
 * Converts a Windows drive-rooted path (`D:\Work\notes.md`) to its MSYS2 / Git
 * Bash POSIX equivalent (`/d/Work/notes.md`).
 */
function windowsDrivePathToMsysPath(value: string): string {
  const drive = value[0].toLowerCase();
  const rest = value.slice(2).replaceAll('\\', '/').replace(/\/+$/, '');
  return rest.length === 0 ? `/${drive}` : `/${drive}${rest}`;
}

/**
 * Returns whether `value` is an absolute POSIX or Windows drive-rooted sandbox
 * path.
 */
export function isAbsoluteSandboxPath(value: string): boolean {
  return posix.isAbsolute(value) || isWindowsDrivePath(value);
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
 * Normalizes an absolute POSIX or Windows drive-rooted path into the canonical
 * slash-separated form used by policy glob matching (`/`-rooted for POSIX,
 * lowercase drive letter `d:/...` for Windows).
 */
export function toCanonicalSandboxMatchPath(value: string): string {
  if (!isWindowsDrivePath(value)) {
    return value.length > 1 && value.endsWith('/')
      ? value.replace(/\/+$/, '')
      : value;
  }
  const slashed = value.replaceAll('\\', '/');
  const lowerDrive = `${slashed[0].toLowerCase()}${slashed.slice(1)}`;
  return lowerDrive.length > 3 && lowerDrive.endsWith('/')
    ? lowerDrive.replace(/\/+$/, '')
    : lowerDrive;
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
  if (!isWindowsDrivePath(workDir) && target.includes('\\')) return false;
  return true;
}

/**
 * Expands a raw tool file path to an absolute sandbox path (optionally
 * collapsing `.` and `..` segments for lexical matching). Supports POSIX,
 * native Windows drive-rooted, and MSYS2 / Git Bash drive sandboxes while
 * rejecting ambiguous Windows forms and POSIX backslashes.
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

  if (isWindowsDrivePath(workDir)) {
    let expanded: string;
    if (filePath === '~') {
      if (homeDir == null) return undefined;
      expanded = homeDir;
    } else if (filePath.startsWith('~/') || filePath.startsWith('~\\')) {
      if (homeDir == null) return undefined;
      expanded = collapse
        ? win32.join(homeDir, filePath.slice(2))
        : `${homeDir.replace(/[\\/]+$/, '')}/${filePath.slice(2).replaceAll('\\', '/')}`;
    } else if (isAmbiguousWindowsPath(filePath)) {
      return undefined;
    } else if (!collapse) {
      if (isWindowsDrivePath(filePath)) {
        return filePath.replaceAll('\\', '/');
      }
      return `${workDir.replace(/[\\/]+$/, '')}/${filePath.replaceAll('\\', '/')}`;
    } else {
      expanded = filePath;
    }

    if (!collapse) return expanded;

    const resolved = win32.resolve(workDir, expanded);
    if (!isWindowsDrivePath(resolved)) return undefined;
    const normalized = toCanonicalSandboxMatchPath(resolved);
    return normalized.length > maxLength ? undefined : normalized;
  }

  let candidate = filePath;
  if (isMsysDrivePath(workDir)) {
    if (isWindowsDrivePath(candidate)) {
      candidate = windowsDrivePathToMsysPath(candidate);
    } else if (
      WINDOWS_DRIVE_RELATIVE_PATTERN.test(candidate) ||
      WINDOWS_UNC_PATTERN.test(candidate) ||
      candidate.startsWith('~\\') ||
      candidate.startsWith('\\')
    ) {
      return undefined;
    } else if (candidate.includes('\\')) {
      candidate = candidate.replaceAll('\\', '/');
    }
  } else if (candidate.includes('\\')) {
    return undefined;
  }

  if (candidate === '~') {
    if (homeDir == null) return undefined;
    return collapse ? toCanonicalSandboxMatchPath(homeDir) : homeDir;
  }

  let expanded = candidate;
  if (expanded.startsWith('~/')) {
    if (homeDir == null) return undefined;
    if (!collapse) {
      const base = homeDir.endsWith('/') ? homeDir.slice(0, -1) : homeDir;
      return `${base}/${expanded.slice(2)}`;
    }
    expanded = posix.join(homeDir, expanded.slice(2));
  } else if (!collapse) {
    if (expanded.startsWith('/')) return expanded;
    const base = workDir.endsWith('/') ? workDir.slice(0, -1) : workDir;
    return `${base}/${expanded}`;
  }

  const resolved = posix.resolve(workDir, expanded);
  const normalized = toCanonicalSandboxMatchPath(resolved);
  return normalized.length > maxLength ? undefined : normalized;
}
