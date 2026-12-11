import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

export type PermissionPathFileSystem = {
  lstat: (targetPath: string) => Promise<unknown>;
  realpath: (targetPath: string) => Promise<string>;
};

export function isUntrustedGlobPattern(
  pattern: unknown,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (typeof pattern !== 'string') return true;
  if (/\.\.|[{}()[\]]/.test(pattern)) return true;
  if (platform === 'win32') {
    return (
      pattern.startsWith('/') ||
      pattern.startsWith('\\') ||
      /^[a-zA-Z]:/.test(pattern)
    );
  }
  return pattern.includes('\\') || pattern.startsWith('/');
}

function isAbsolutePermissionPath(
  targetPath: string,
  pathApi: typeof path.posix | typeof path.win32,
  isWin32: boolean,
): boolean {
  if (!isWin32) return pathApi.isAbsolute(targetPath);
  return (
    /^[a-zA-Z]:[\\/]/.test(targetPath) ||
    targetPath.startsWith('\\\\') ||
    targetPath.startsWith('//')
  );
}

function isAmbiguousWindowsPath(filePath: string): boolean {
  return (
    /^[a-zA-Z]:(?![\\/])/.test(filePath) || /^[\\/](?![\\/])/.test(filePath)
  );
}

function isCandidateWithinRoot({
  root,
  candidate,
  pathApi,
  isWin32,
}: {
  root: string;
  candidate: string;
  pathApi: typeof path.posix | typeof path.win32;
  isWin32: boolean;
}): boolean {
  const relative = pathApi.relative(root, candidate);
  if (relative === '') return true;
  if (relative === '..') return false;
  if (relative.startsWith(`..${pathApi.sep}`) || relative.startsWith('../')) {
    return false;
  }
  if (pathApi.isAbsolute(relative)) return false;
  if (isWin32 && /^[a-zA-Z]:/.test(relative)) return false;
  return true;
}

export async function areFileToolPathsTrusted(options: {
  workDir: string;
  cwd: string;
  paths: readonly string[];
  access: 'read' | 'write';
  readableSkillRoots: readonly string[];
  additionalDirectories?: readonly string[];
  platform?: NodeJS.Platform;
  fs?: PermissionPathFileSystem;
}): Promise<boolean> {
  if (options.paths.length === 0) return false;
  const platform = options.platform ?? process.platform;
  const isWin32 = platform === 'win32';
  const pathApi = isWin32 ? path.win32 : path.posix;
  const fsLstat = options.fs?.lstat ?? lstat;
  const fsRealpath = options.fs?.realpath ?? realpath;

  try {
    const roots = [await fsRealpath(options.workDir)];
    /*
     * Additional directories are granted to Claude Code for reading and
     * writing, like the working directory. Only absolute paths are trusted so
     * a relative entry cannot widen trust relative to an unknown directory.
     */
    const trustedRoots = [
      ...(options.additionalDirectories ?? []).filter(root =>
        isAbsolutePermissionPath(root, pathApi, isWin32),
      ),
      ...(options.access === 'read' ? options.readableSkillRoots : []),
    ];
    for (const root of trustedRoots) {
      try {
        roots.push(await fsRealpath(root));
      } catch {
        continue;
      }
    }
    for (const filePath of options.paths) {
      /*
       * Grep and Glob trim paths and expand home-directory shorthand after
       * the approval hook. Require approval for these forms so a literal
       * workdir-relative path cannot authorize a different resolved path.
       */
      if (
        typeof filePath !== 'string' ||
        filePath.length === 0 ||
        filePath !== filePath.trim() ||
        filePath === '~' ||
        filePath.startsWith('~/') ||
        (isWin32 &&
          (filePath.startsWith('~\\') || isAmbiguousWindowsPath(filePath)))
      ) {
        return false;
      }
      if (
        !isAbsolutePermissionPath(filePath, pathApi, isWin32) &&
        !isAbsolutePermissionPath(options.cwd, pathApi, isWin32)
      ) {
        return false;
      }
      const absolutePath = isAbsolutePermissionPath(filePath, pathApi, isWin32)
        ? filePath
        : options.cwd.endsWith('/') || (isWin32 && options.cwd.endsWith('\\'))
          ? `${options.cwd}${filePath}`
          : `${options.cwd}${pathApi.sep}${filePath}`;
      /*
       * Native runtimes differ in whether they normalize parent components
       * before filesystem access. Both interpretations must stay within a
       * trusted root, including when a symlink precedes a parent component.
       */
      for (const candidatePath of new Set([
        absolutePath,
        pathApi.normalize(absolutePath),
      ])) {
        const candidate = await resolvePermissionPath({
          filePath: candidatePath,
          pathApi,
          fsLstat,
          fsRealpath,
        });
        if (
          !roots.some(root =>
            isCandidateWithinRoot({ root, candidate, pathApi, isWin32 }),
          )
        )
          return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function resolvePermissionPath(options: {
  filePath: string;
  pathApi: typeof path.posix | typeof path.win32;
  fsLstat: PermissionPathFileSystem['lstat'];
  fsRealpath: PermissionPathFileSystem['realpath'];
}): Promise<string> {
  const { pathApi, fsLstat, fsRealpath } = options;
  let existingPath = options.filePath;
  const missing: string[] = [];
  for (;;) {
    let exists = true;
    try {
      await fsLstat(existingPath);
    } catch (error) {
      if (
        error == null ||
        typeof error !== 'object' ||
        !('code' in error) ||
        error.code !== 'ENOENT'
      )
        throw error;
      exists = false;
    }
    if (exists) return pathApi.join(await fsRealpath(existingPath), ...missing);
    const parent = pathApi.dirname(existingPath);
    const segment = pathApi.basename(existingPath);
    if (parent === existingPath || segment === '.' || segment === '..') {
      throw new Error('Unable to resolve permission path.');
    }
    missing.unshift(segment);
    existingPath = parent;
  }
}
