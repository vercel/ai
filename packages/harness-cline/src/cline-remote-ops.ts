import path from 'node:path';
import { createGlobMatcherV2, shellQuote } from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';

/**
 * Sandbox-backed implementations of the Cline harness's built-in tools.
 *
 * The Cline runtime executes on the host, but the workspace the model reasons
 * about lives in the sandbox — every file/shell operation goes through the
 * restricted `SandboxSession` surface. Relative paths resolve against the
 * per-session working directory the framework created.
 */
export interface ClineRemoteOpsOptions {
  readonly sandbox: Experimental_SandboxSession;
  /** Absolute sandbox path of the session's working directory. */
  readonly workDir: string;
}

export interface ClineRemoteOps {
  resolvePath(inputPath: string): string;
  readFile(inputPath: string): Promise<string>;
  writeFile(inputPath: string, content: string): Promise<void>;
  editFile(inputPath: string, oldText: string, newText: string): Promise<void>;
  bash(
    command: string,
    input?: {
      /** Timeout in seconds (the `bash` tool contract). */
      timeout?: number;
      signal?: AbortSignal;
    },
  ): Promise<{ output: string; exitCode: number }>;
  grep(
    pattern: string,
    input?: {
      path?: string;
      glob?: string;
      ignoreCase?: boolean;
      literal?: boolean;
      context?: number;
      limit?: number;
    },
  ): Promise<string>;
  glob(pattern: string, inputPath?: string, limit?: number): Promise<string[]>;
  ls(inputPath?: string, limit?: number): Promise<string[]>;
}

const MAX_CANONICAL_PATH_OUTPUT_LENGTH = 64 * 1024;
const CANONICAL_PATH_FRAME = '__AI_SDK_CLINE_PATH_FRAME__';

/*
 * Portable POSIX shell helpers for canonicalizing sandbox paths without losing
 * embedded or trailing newlines:
 * - `canonical` frames `realpath` / `readlink -f` output before command
 *   substitution and strips only the single tool-owned `\n` + frame suffix.
 * - `resolve` walks missing segments using parameter expansion instead of
 *   `dirname` / `basename` command substitutions, which would strip trailing
 *   newlines from segment names.
 * - Output is emitted as base64-encoded single-line records terminated by `E`.
 */
const CANONICAL_PATH_SHELL_PRELUDE = [
  `frame=${CANONICAL_PATH_FRAME}`,
  "nl='\n'",
  "b64() { printf '%s' \"$1\" | base64 | tr -d '\\r\\n'; }",
  'canonical() {',
  '  canonical_path=',
  '  [ -e "$1" ] || return 1',
  '  if command -v realpath >/dev/null 2>&1; then',
  '    canonical_framed=$(realpath "$1" 2>/dev/null; canonical_status=$?; printf \'%s\' "$frame"; exit "$canonical_status") || return 1',
  '  elif command -v readlink >/dev/null 2>&1; then',
  '    canonical_framed=$(readlink -f "$1" 2>/dev/null; canonical_status=$?; printf \'%s\' "$frame"; exit "$canonical_status") || return 1',
  '  else',
  '    return 1',
  '  fi',
  '  case "$canonical_framed" in',
  '    *"$nl$frame") canonical_path=${canonical_framed%"$nl$frame"} ;;',
  '    *) return 1 ;;',
  '  esac',
  '  case "$canonical_path" in',
  '    /*) ;;',
  '    *) return 1 ;;',
  '  esac',
  '  if [ "$canonical_path" != / ]; then',
  '    canonical_path=${canonical_path%/}',
  '  fi',
  '}',
].join('\n');

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function withoutTrailingSlashes(filePath: string): string {
  const trimmed = filePath.replace(/\/+$/, '');
  return trimmed.length === 0 ? '/' : trimmed;
}

type ParsedCanonicalResolution =
  | {
      readonly kind: 'ok';
      readonly workDir: string;
      readonly target: string;
    }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'failed' };

function decodeCanonicalPath(encoded: string): string | undefined {
  if (
    encoded.length === 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      encoded,
    )
  ) {
    return undefined;
  }
  try {
    const decoded = utf8Decoder.decode(Buffer.from(encoded, 'base64'));
    if (!path.posix.isAbsolute(decoded) || decoded.includes('\0')) {
      return undefined;
    }
    return withoutTrailingSlashes(path.posix.normalize(decoded));
  } catch {
    return undefined;
  }
}

function parseCanonicalResolutionOutput(
  stdout: string,
): ParsedCanonicalResolution {
  const lines = stdout.split(/\r?\n/);
  if (lines.pop() !== '' || lines.at(-1) !== 'E') {
    return { kind: 'failed' };
  }
  let workDir: string | undefined;
  let target: string | undefined;
  for (const line of lines.slice(0, -1)) {
    if (line === 'ERR NOT_FOUND') {
      return { kind: 'not-found' };
    }
    if (line === 'ERR FAILED') {
      return { kind: 'failed' };
    }
    const parts = line.split(' ');
    if (parts.length !== 2) {
      return { kind: 'failed' };
    }
    if (parts[0] === 'W' && workDir === undefined) {
      workDir = decodeCanonicalPath(parts[1]);
      if (workDir === undefined) {
        return { kind: 'failed' };
      }
    } else if (parts[0] === 'P' && target === undefined) {
      target = decodeCanonicalPath(parts[1]);
      if (target === undefined) {
        return { kind: 'failed' };
      }
    } else {
      return { kind: 'failed' };
    }
  }
  if (workDir === undefined || target === undefined) {
    return { kind: 'failed' };
  }
  return { kind: 'ok', workDir, target };
}

export function createClineRemoteOps(
  options: ClineRemoteOpsOptions,
): ClineRemoteOps {
  const { sandbox, workDir } = options;
  if (workDir.includes('\0')) {
    throw new Error(`Cline workDir must not contain NUL bytes: ${workDir}`);
  }
  const normalizedWorkDir = withoutTrailingSlashes(
    path.posix.normalize(workDir),
  );

  const isInsidePath = ({
    parent,
    candidate,
  }: {
    parent: string;
    candidate: string;
  }): boolean => {
    const relative = path.posix.relative(parent, candidate);
    return (
      relative === '' ||
      (relative !== '..' &&
        !relative.startsWith('../') &&
        !path.posix.isAbsolute(relative))
    );
  };

  const assertWorkspacePath = (
    inputPath: string,
    workspaceRoot: string = normalizedWorkDir,
  ): string => {
    const normalized = withoutTrailingSlashes(path.posix.normalize(inputPath));
    if (!isInsidePath({ parent: workspaceRoot, candidate: normalized })) {
      throw new Error(`Cline path escapes the workspace: ${inputPath}`);
    }
    return normalized;
  };

  const resolvePath = (inputPath: string): string => {
    if (inputPath.includes('\0')) {
      throw new Error(`Cline path must not contain NUL bytes: ${inputPath}`);
    }
    const resolved = path.posix.isAbsolute(inputPath)
      ? path.posix.normalize(inputPath)
      : path.posix.normalize(path.posix.join(normalizedWorkDir, inputPath));
    return assertWorkspacePath(resolved);
  };

  const runShell = async ({
    command,
    signal,
  }: {
    command: string;
    signal?: AbortSignal;
  }): Promise<{ exitCode: number; output: string }> => {
    // `sandbox.run({ command })` already wraps in a shell; interpolated
    // paths/values inside `command` are quoted with `shellQuote` by callers.
    const result = await sandbox.run({
      command,
      workingDirectory: normalizedWorkDir,
      ...(signal ? { abortSignal: signal } : {}),
    });
    return {
      exitCode: result.exitCode,
      output: `${result.stdout}${result.stderr}`,
    };
  };

  const runCanonicalResolutionScript = async (
    command: string,
  ): Promise<{
    readonly exitCode: number;
    readonly parsed: ParsedCanonicalResolution;
  }> => {
    const result = await sandbox.run({
      command,
      workingDirectory: normalizedWorkDir,
      maxOutputLength: MAX_CANONICAL_PATH_OUTPUT_LENGTH,
    });
    if (
      result.stdoutLength !== undefined &&
      result.stdoutLength > result.stdout.length
    ) {
      return { exitCode: result.exitCode, parsed: { kind: 'failed' } };
    }
    return {
      exitCode: result.exitCode,
      parsed: parseCanonicalResolutionOutput(result.stdout),
    };
  };

  const resolveExistingSandboxPath = async ({
    remotePath,
    inputPath,
    missingMessage,
  }: {
    remotePath: string;
    inputPath: string;
    missingMessage?: string;
  }): Promise<{ readonly workDir: string; readonly target: string }> => {
    const { exitCode, parsed } = await runCanonicalResolutionScript(
      [
        CANONICAL_PATH_SHELL_PRELUDE,
        `workdir=${shellQuote(normalizedWorkDir)}`,
        `target=${shellQuote(remotePath)}`,
        'canonical "$workdir" || { printf \'ERR FAILED\\nE\\n\'; exit 3; }',
        'canonical_workdir=$canonical_path',
        'if [ ! -e "$target" ]; then printf \'ERR NOT_FOUND\\nE\\n\'; exit 2; fi',
        'canonical "$target" || { printf \'ERR FAILED\\nE\\n\'; exit 3; }',
        'printf \'W %s\\nP %s\\nE\\n\' "$(b64 "$canonical_workdir")" "$(b64 "$canonical_path")"',
      ].join('\n'),
    );

    if (parsed.kind === 'not-found') {
      throw new Error(missingMessage ?? `Path not found: ${inputPath}`);
    }
    if (exitCode !== 0 || parsed.kind !== 'ok') {
      throw new Error(`Unable to resolve path: ${inputPath}`);
    }
    return { workDir: parsed.workDir, target: parsed.target };
  };

  const resolveReadableSandboxPath = async ({
    remotePath,
    inputPath,
    missingMessage,
  }: {
    remotePath: string;
    inputPath: string;
    missingMessage?: string;
  }): Promise<string> => {
    const resolved = await resolveExistingSandboxPath({
      remotePath,
      inputPath,
      ...(missingMessage ? { missingMessage } : {}),
    });
    return assertWorkspacePath(resolved.target, resolved.workDir);
  };

  const resolveWritableSandboxPath = async ({
    remotePath,
    inputPath,
  }: {
    remotePath: string;
    inputPath: string;
  }): Promise<string> => {
    const { exitCode, parsed } = await runCanonicalResolutionScript(
      [
        CANONICAL_PATH_SHELL_PRELUDE,
        `workdir=${shellQuote(normalizedWorkDir)}`,
        `target=${shellQuote(remotePath)}`,
        'canonical "$workdir" || { printf \'ERR FAILED\\nE\\n\'; exit 3; }',
        'canonical_workdir=$canonical_path',
        'resolve_target=$target',
        'resolve_missing=',
        'while [ ! -e "$resolve_target" ] && [ ! -L "$resolve_target" ]; do',
        '  resolve_parent=${resolve_target%/*}',
        '  [ -n "$resolve_parent" ] || resolve_parent=/',
        '  resolve_segment=${resolve_target##*/}',
        '  if [ "$resolve_parent" = "$resolve_target" ] || [ -z "$resolve_segment" ] || [ "$resolve_segment" = . ] || [ "$resolve_segment" = .. ]; then',
        "    printf 'ERR NOT_FOUND\\nE\\n'",
        '    exit 2',
        '  fi',
        '  resolve_missing=/$resolve_segment$resolve_missing',
        '  resolve_target=$resolve_parent',
        'done',
        'if [ -L "$resolve_target" ] && [ ! -e "$resolve_target" ]; then printf \'ERR FAILED\\nE\\n\'; exit 3; fi',
        'canonical "$resolve_target" || { printf \'ERR FAILED\\nE\\n\'; exit 3; }',
        'resolved=${canonical_path%/}$resolve_missing',
        '[ -n "$resolved" ] || resolved=/',
        'printf \'W %s\\nP %s\\nE\\n\' "$(b64 "$canonical_workdir")" "$(b64 "$resolved")"',
      ].join('\n'),
    );

    if (exitCode !== 0 || parsed.kind !== 'ok') {
      throw new Error(`Unable to resolve path: ${inputPath}`);
    }
    return assertWorkspacePath(parsed.target, parsed.workDir);
  };

  const readFile = async (inputPath: string): Promise<string> => {
    const remotePath = resolvePath(inputPath);
    const resolved = await resolveReadableSandboxPath({
      remotePath,
      inputPath,
      missingMessage: `File not found: ${inputPath}`,
    });
    const content = await sandbox.readTextFile({ path: resolved });
    if (content == null) {
      throw new Error(`File not found: ${inputPath}`);
    }
    return content;
  };

  const writeFile = async (
    inputPath: string,
    content: string,
  ): Promise<void> => {
    const remotePath = resolvePath(inputPath);
    const resolved = await resolveWritableSandboxPath({
      remotePath,
      inputPath,
    });
    // `writeTextFile` creates parent directories recursively per the
    // SandboxSession contract, so no explicit mkdir is needed.
    await sandbox.writeTextFile({ path: resolved, content });
  };

  const editFile = async (
    inputPath: string,
    oldText: string,
    newText: string,
  ): Promise<void> => {
    const remotePath = resolvePath(inputPath);
    const resolved = await resolveReadableSandboxPath({
      remotePath,
      inputPath,
      missingMessage: `File not found: ${inputPath}`,
    });
    const current = await sandbox.readTextFile({ path: resolved });
    if (current == null) {
      throw new Error(`File not found: ${inputPath}`);
    }
    const index = current.indexOf(oldText);
    if (index === -1) {
      throw new Error(`Text to replace was not found in ${inputPath}`);
    }
    const updated = `${current.slice(0, index)}${newText}${current.slice(
      index + oldText.length,
    )}`;
    await writeFile(inputPath, updated);
  };

  return {
    resolvePath,
    readFile,
    writeFile,
    editFile,

    async bash(command, input) {
      const controller = new AbortController();
      // `input.timeout` is expressed in seconds (the `bash` tool contract),
      // so convert to milliseconds for `setTimeout`.
      const timeoutId =
        typeof input?.timeout === 'number' && input.timeout > 0
          ? setTimeout(() => controller.abort(), input.timeout * 1000)
          : undefined;

      const forwardedSignal = input?.signal;
      const onAbort = () => controller.abort();
      forwardedSignal?.addEventListener('abort', onAbort, { once: true });

      try {
        const result = await runShell({
          command,
          signal: controller.signal,
        });
        return { output: result.output, exitCode: result.exitCode };
      } finally {
        forwardedSignal?.removeEventListener('abort', onAbort);
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
      }
    },

    async grep(pattern, input = {}) {
      const inputPath = input.path ?? '.';
      const remotePath = resolvePath(inputPath);
      const target = await resolveReadableSandboxPath({
        remotePath,
        inputPath,
      });
      const flags = [
        '-r',
        '-n',
        '--binary-files=without-match',
        ...(input.ignoreCase ? ['-i'] : []),
        ...(input.literal ? ['-F'] : []),
        ...(typeof input.context === 'number' && input.context > 0
          ? ['-C', String(input.context)]
          : []),
        ...(input.glob ? ['--include', input.glob] : []),
      ];
      const limit = Math.max(1, input.limit ?? 100);
      const result = await runShell({
        command: [
          `if [ ! -e ${shellQuote(
            target,
          )} ]; then echo "__CLINE_GREP_NOT_FOUND__"; exit 2; fi`,
          `grep ${flags.map(shellQuote).join(' ')} -- ${shellQuote(
            pattern,
          )} ${shellQuote(target)} 2>/dev/null | head -n ${limit}`,
        ].join('; '),
      });

      const output = result.output.trim();
      if (output.includes('__CLINE_GREP_NOT_FOUND__')) {
        throw new Error(`Path not found: ${input.path ?? '.'}`);
      }
      return output || 'No matches found';
    },

    async glob(pattern, inputPath = '.', limit = 1_000) {
      const matcher = createGlobMatcherV2({
        pattern,
        braceExpansion: true,
      });
      const remotePath = resolvePath(inputPath);
      const target = await resolveReadableSandboxPath({
        remotePath,
        inputPath,
      });
      const result = await runShell({
        command: [
          `if [ ! -e ${shellQuote(
            target,
          )} ]; then echo "__CLINE_FIND_NOT_FOUND__"; exit 2; fi`,
          `if [ -d ${shellQuote(target)} ]; then find ${shellQuote(
            target,
          )} ! -path ${shellQuote(
            target,
          )} \\( -name .git -o -name node_modules \\) -prune -o -type f -print; else printf '%s\\n' ${shellQuote(target)}; fi`,
        ].join('; '),
      });

      const output = result.output.trim();
      if (output.includes('__CLINE_FIND_NOT_FOUND__')) {
        throw new Error(`Path not found: ${inputPath}`);
      }

      const matched: string[] = [];
      for (const absolutePath of output.split('\n')) {
        if (absolutePath.length === 0) continue;
        const candidate =
          absolutePath === target
            ? path.posix.basename(absolutePath)
            : path.posix.relative(target, absolutePath);
        if (candidate.length === 0) continue;
        if (matcher.match({ path: candidate })) {
          matched.push(candidate);
        }
        if (matcher.isBudgetExceeded()) {
          throw new Error(
            'The glob search exceeded its matching budget. Search a subdirectory or simplify the pattern.',
          );
        }
      }

      return matched
        .sort((left, right) =>
          left.toLowerCase().localeCompare(right.toLowerCase()),
        )
        .slice(0, limit);
    },

    async ls(inputPath = '.', limit = 500) {
      const remotePath = resolvePath(inputPath);
      const target = await resolveReadableSandboxPath({
        remotePath,
        inputPath,
      });
      const result = await runShell({
        command: [
          `if [ ! -e ${shellQuote(
            target,
          )} ]; then echo "__CLINE_LS_NOT_FOUND__"; exit 2; fi`,
          `if [ ! -d ${shellQuote(
            target,
          )} ]; then echo "__CLINE_LS_NOT_DIR__"; exit 3; fi`,
          `cd ${shellQuote(target)}`,
          'ls -1Ap',
        ].join('; '),
      });

      const output = result.output.trim();
      if (output.includes('__CLINE_LS_NOT_FOUND__')) {
        throw new Error(`Path not found: ${inputPath}`);
      }
      if (output.includes('__CLINE_LS_NOT_DIR__')) {
        throw new Error(`Not a directory: ${inputPath}`);
      }

      return output
        .split('\n')
        .filter(Boolean)
        .map(line => line.replace(/[*=@|]$/, ''))
        .sort((left, right) =>
          left.toLowerCase().localeCompare(right.toLowerCase()),
        )
        .slice(0, limit);
    },
  };
}
