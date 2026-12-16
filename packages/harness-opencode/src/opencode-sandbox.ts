import { posix } from 'node:path';
import type { HarnessV2ScopedSandboxSession } from '@ai-sdk/harness';
import {
  createGlobMatcherV2,
  runBoundedSandboxCommand,
  shellQuote,
} from '@ai-sdk/harness/utils';
import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import type { Environment } from '@opencode/core/environment/index';
import type { Ripgrep } from '@opencode/core/ripgrep';
import type { Entry, Match } from '@opencode/schema/filesystem';
import type { Effect } from 'effect';
import type { OpenCodeBuiltinToolName } from './opencode-builtin-tools';
import type { OpenCodeModules } from './opencode-loader';

/**
 * Regex matching OpenCode's truncation suffix in tool output, which names the
 * host path of the full output or the reason it could not be saved there.
 */
export const SAVED_OUTPUT_PATTERN =
  /; full output (?:saved to|could not be saved:) [^\]\n]+\]/g;

/**
 * Replacement text for truncated tool output so host paths are never leaked to
 * the model.
 */
export const SAVED_OUTPUT_REPLACEMENT = '; the rest is not shown]';

/**
 * Shell binaries whose `-c <script>` invocation runs as a shell script inside
 * the sandbox.
 */
const SHELL_BINARIES = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const MAX_OPENCODE_READ_BYTES = 10 * 1024 * 1024;
const MAX_SHELL_OUTPUT_BYTES = 16 * 1024 * 1024;
const MAX_SEARCH_OUTPUT_LENGTH = 4 * 1024 * 1024;
const MAX_PATH_OP_OUTPUT_LENGTH = 64 * 1024;
const MAX_LIST_DIRECTORY_OUTPUT_LENGTH = 8 * 1024 * 1024;
const NOT_FOUND_EXIT_CODE = 3;
const WRONG_TYPE_EXIT_CODE = 4;

const EXIT_MISSING_FUNCTION = [
  'exit_missing() {',
  '  error=$(LC_ALL=C; { : < "$1"; } 2>&1)',
  '  case $error in',
  `    *": No such file or directory" | *": Not a directory") exit ${NOT_FOUND_EXIT_CODE} ;;`,
  '  esac',
  '  echo "${error:-Cannot access $1}" >&2',
  '  exit 1',
  '}',
].join('\n');

/**
 * Stats a path inside the sandbox workspace via a bounded bash command,
 * returning `null` when the path does not exist.
 */
async function statSandboxPath(options: {
  workspace: SandboxWorkspace;
  path: string;
  abortSignal?: AbortSignal;
}): Promise<{ type: 'file' | 'directory' | 'other'; size: number } | null> {
  const command = [
    `target=${shellQuote(options.path)}`,
    EXIT_MISSING_FUNCTION,
    '[ -e "$target" ] || exit_missing "$target"',
    'if [ -f "$target" ]; then type=file; elif [ -d "$target" ]; then type=directory; else type=other; fi',
    'size=$(stat -L -c %s -- "$target" 2>/dev/null || stat -L -f %z -- "$target" 2>/dev/null || stat -c %s -- "$target" 2>/dev/null) || exit 1',
    `printf '%s %s' "$type" "$size"`,
  ].join('\n');
  const result = await runBoundedSandboxCommand({
    workspace: options.workspace,
    command,
    maxOutputLength: MAX_PATH_OP_OUTPUT_LENGTH,
    abortSignal: options.abortSignal,
  });
  if (result.exitCode === NOT_FOUND_EXIT_CODE) return null;
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to stat ${options.path}: ${result.stderr.trim() || `exit ${result.exitCode}`}`,
    );
  }
  const [type, size] = result.stdout.trim().split(' ');
  return {
    type: type === 'file' || type === 'directory' ? type : 'other',
    size: Number(size),
  };
}

/**
 * Lists directory entries inside the sandbox workspace via a bounded bash
 * command, returning `null` when the directory does not exist.
 */
async function listSandboxDirectory(options: {
  workspace: SandboxWorkspace;
  path: string;
  abortSignal?: AbortSignal;
}): Promise<Array<{
  name: string;
  type: 'file' | 'directory' | 'symlink' | 'other';
}> | null> {
  const command = [
    `target=${shellQuote(options.path)}`,
    EXIT_MISSING_FUNCTION,
    'if [ ! -d "$target" ]; then',
    '  [ -e "$target" ] || exit_missing "$target"',
    '  echo "Not a directory" >&2',
    `  exit ${WRONG_TYPE_EXIT_CODE}`,
    'fi',
    'case $target in /*) dir=$target ;; *) dir=./$target ;; esac',
    'cd -P -- "$dir" || exit 1',
    '[ -r . ] || { echo "Permission denied" >&2; exit 1; }',
    'shopt -s dotglob nullglob',
    'for name in *; do',
    '  if [ -L "$name" ]; then type=symlink',
    '  elif [ -f "$name" ]; then type=file',
    '  elif [ -d "$name" ]; then type=directory',
    '  else type=other',
    '  fi',
    `  printf '%s %s\\0' "$type" "$name"`,
    'done',
  ].join('\n');
  const result = await runBoundedSandboxCommand({
    workspace: options.workspace,
    command,
    maxOutputLength: MAX_LIST_DIRECTORY_OUTPUT_LENGTH,
    abortSignal: options.abortSignal,
  });
  if (result.exitCode === NOT_FOUND_EXIT_CODE) return null;
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to list ${options.path}: ${result.stderr.trim() || `exit ${result.exitCode}`}`,
    );
  }
  return result.stdout
    .split('\0')
    .filter(record => record !== '')
    .map(record => {
      const separator = record.indexOf(' ');
      const rawType = record.slice(0, separator);
      const type =
        rawType === 'file' || rawType === 'directory' || rawType === 'symlink'
          ? rawType
          : 'other';
      return {
        name: record.slice(separator + 1),
        type,
      };
    });
}

/**
 * Deletes a file or symlink inside the sandbox workspace via a bounded bash
 * command, returning `false` when the path does not exist.
 */
async function deleteSandboxFile(options: {
  workspace: SandboxWorkspace;
  path: string;
  abortSignal?: AbortSignal;
}): Promise<boolean> {
  const command = [
    `target=${shellQuote(options.path)}`,
    EXIT_MISSING_FUNCTION,
    'if [ -d "$target" ] && [ ! -L "$target" ]; then',
    '  echo "Is a directory" >&2',
    `  exit ${WRONG_TYPE_EXIT_CODE}`,
    'fi',
    '[ -e "$target" ] || [ -L "$target" ] || exit_missing "$target"',
    'rm -f -- "$target"',
  ].join('\n');
  const result = await runBoundedSandboxCommand({
    workspace: options.workspace,
    command,
    maxOutputLength: MAX_PATH_OP_OUTPUT_LENGTH,
    abortSignal: options.abortSignal,
  });
  if (result.exitCode === NOT_FOUND_EXIT_CODE) return false;
  if (result.exitCode === WRONG_TYPE_EXIT_CODE) {
    throw new Error(`Cannot delete ${options.path}: it is a directory.`);
  }
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to delete ${options.path}: ${result.stderr.trim() || `exit ${result.exitCode}`}`,
    );
  }
  return true;
}

/**
 * Reads only the requested byte range `[offset, offset + length)` from a
 * sandbox file stream, cancelling the reader as soon as `offset + length`
 * bytes have been seen and rejecting ranges past `maxBytes`.
 */
async function readRangeFromStream(options: {
  stream: ReadableStream<Uint8Array>;
  offset: number;
  length: number;
  maxBytes: number;
  path: string;
}): Promise<Uint8Array> {
  const safeOffset = Math.max(0, Math.floor(options.offset));
  const safeLength = Math.max(0, Math.floor(options.length));
  const end = safeOffset + safeLength;
  if (end > options.maxBytes) {
    const reader = options.stream.getReader();
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    throw new Error(
      `Sandbox file ${JSON.stringify(options.path)} range [${safeOffset}, ${end}) exceeds the maximum readable size of ${options.maxBytes} bytes.`,
    );
  }
  if (safeLength === 0) {
    const reader = options.stream.getReader();
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    return new Uint8Array(0);
  }

  const reader = options.stream.getReader();
  const chunks: Uint8Array[] = [];
  let seen = 0;
  let collected = 0;
  try {
    while (seen < end) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value == null || value.byteLength === 0) continue;
      const chunkStart = seen;
      const chunkEnd = seen + value.byteLength;
      seen = chunkEnd;
      if (chunkEnd <= safeOffset) continue;
      const sliceStart = Math.max(0, safeOffset - chunkStart);
      const sliceEnd = Math.min(value.byteLength, end - chunkStart);
      if (sliceEnd > sliceStart) {
        const piece = value.subarray(sliceStart, sliceEnd);
        chunks.push(piece);
        collected += piece.byteLength;
      }
      if (seen >= end) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(collected);
  let writeOffset = 0;
  for (const chunk of chunks) {
    out.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }
  return out;
}

/**
 * Iterates a spawned process output stream while enforcing a shared byte
 * budget across stdout and stderr, triggering `onOverflow` and cancelling the
 * reader when the budget is exhausted.
 *
 * @yields Chunks of output bytes within the configured budget.
 */
async function* iterateBoundedStream(options: {
  stream: ReadableStream<Uint8Array>;
  budget: { totalBytes: number; overflowed: boolean };
  maxBytes: number;
  onOverflow: () => void;
}): AsyncGenerator<Uint8Array, void, undefined> {
  const reader = options.stream.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value == null || value.byteLength === 0) continue;
      const remaining = options.maxBytes - options.budget.totalBytes;
      if (remaining <= 0) {
        options.budget.overflowed = true;
        options.onOverflow();
        await reader.cancel().catch(() => {});
        break;
      }
      if (value.byteLength > remaining) {
        options.budget.totalBytes += remaining;
        options.budget.overflowed = true;
        yield value.subarray(0, remaining);
        options.onOverflow();
        await reader.cancel().catch(() => {});
        break;
      }
      options.budget.totalBytes += value.byteLength;
      yield value;
    }
  } catch {
  } finally {
    reader.releaseLock();
  }
}

/**
 * Fixed allowlist of environment variables forwarded to sandbox commands so
 * host secrets never leak into the sandbox.
 */
export function buildSandboxCommandEnv(options: {
  /**
   * Requested environment from OpenCode's `ChildProcessSpawner`.
   */
  requested?: Record<string, string | undefined>;
}): Record<string, string> {
  const env: Record<string, string> = Object.assign(Object.create(null), {
    TERM: 'xterm-256color',
    OPENCODE_TERMINAL: '1',
    AGENT: '1',
    OPENCODE: '1',
    AI_AGENT: 'opencode',
  });
  const session = options.requested?.OPENCODE_SESSION_ID;
  if (
    typeof session === 'string' &&
    /^ses_[A-Za-z0-9_-]{1,200}$/.test(session)
  ) {
    env.OPENCODE_SESSION_ID = session;
  }
  return env;
}

/**
 * Adapts OpenCode's ripgrep arguments for sandbox environments.
 */
export function adaptRipgrepArgs(options: {
  /**
   * Arguments OpenCode passed to `rg`.
   */
  args: readonly string[];
}): string[] {
  const out: string[] = [];
  for (let index = 0; index < options.args.length; index += 1) {
    const arg = options.args[index];
    if (arg === '--no-config' || arg === '--no-messages') {
      continue;
    }
    if (arg === '--') {
      const pattern = options.args[index + 1];
      if (pattern !== undefined) {
        out.push('-e', pattern);
      }
      out.push(...options.args.slice(index + 2));
      break;
    }
    out.push(arg);
  }
  return out;
}

/**
 * Converts a `(command, args)` pair from OpenCode's spawner into a single shell
 * command string executed inside the sandbox.
 */
export function formatSandboxCommand(options: {
  /**
   * Executable name or path.
   */
  command: string;

  /**
   * Argument list.
   */
  args: readonly string[];
}): string {
  const name = options.command.split(/[\\/]/).pop() ?? options.command;
  if (
    SHELL_BINARIES.has(name) &&
    options.args[0] === '-c' &&
    typeof options.args[1] === 'string'
  ) {
    return options.args[1];
  }
  const effectiveArgs =
    name === 'rg' ? adaptRipgrepArgs({ args: options.args }) : options.args;
  return [shellQuote(name), ...effectiveArgs.map(arg => shellQuote(arg))].join(
    ' ',
  );
}

/**
 * Edits applied to OpenCode's native built-in tool descriptions so they
 * accurately reflect sandbox execution (Linux bash, no background jobs, no
 * host-side saved output paths).
 */
const DESCRIPTION_EDITS: ReadonlyArray<{
  readonly tool: OpenCodeBuiltinToolName;
  readonly from: RegExp;
  readonly to: string;
}> = [
  {
    tool: 'shell',
    from: /Commands run on [^.]+ using [^.]+\./,
    to: 'Commands run on Linux using bash.',
  },
  {
    tool: 'shell',
    from: /When output is large, the full result is saved to a file and a truncated preview is returned\./,
    to: 'When output is large, a truncated preview is returned.',
  },
  {
    tool: 'shell',
    from: / ?Commands still running after their timeout move to the background\. Background commands return immediately, and you will be notified when they complete\./,
    to: ' Commands accept an optional timeout.',
  },
];

/**
 * Tool definition shape exposed by OpenCode's `context` hook.
 */
export type OpenCodeModelToolDefinition = {
  /**
   * Model-facing tool description.
   */
  description: string;

  /**
   * JSON Schema describing tool input parameters.
   */
  input: Record<string, unknown>;
};

/**
 * Rewrites a built-in tool's model-facing definition for sandbox execution and
 * removes `shell.background` since commands end with their tool call.
 */
export function adaptWorkspaceBuiltinTool(options: {
  /**
   * Built-in tool name.
   */
  name: OpenCodeBuiltinToolName;

  /**
   * Original tool definition from OpenCode.
   */
  tool: OpenCodeModelToolDefinition;
}): OpenCodeModelToolDefinition {
  let { description } = options.tool;
  for (const edit of DESCRIPTION_EDITS) {
    if (edit.tool === options.name) {
      description = description.replace(edit.from, edit.to);
    }
  }
  let { input } = options.tool;
  if (options.name === 'shell') {
    const rawProps = input.properties;
    const properties: Record<
      string,
      Record<string, unknown>
    > = typeof rawProps === 'object' && rawProps !== null
      ? { ...(rawProps as Record<string, Record<string, unknown>>) }
      : {};
    delete properties.background;
    if (
      properties.timeout != null &&
      typeof properties.timeout.description === 'string'
    ) {
      properties.timeout = {
        ...properties.timeout,
        description:
          'Optional timeout in milliseconds (default 120000). When it expires, the command is stopped.',
      };
    }
    const nextInput: Record<string, unknown> = Object.assign(
      Object.create(null),
      input,
      { properties },
    );
    if (Array.isArray(input.required)) {
      nextInput.required = input.required.filter(item => item !== 'background');
    }
    input = nextInput;
  }
  return { description, input };
}

/**
 * Checks whether `normalizedTarget` starts with `normalizedPrefix` segment by
 * segment (case-insensitively) and returns the remaining relative segments when
 * matched.
 */
function matchVirtualWorkspacePrefix(options: {
  normalizedTarget: string;
  normalizedWorkspaceDir: string;
}): string | undefined {
  const workspaceSegments =
    options.normalizedWorkspaceDir === '/'
      ? []
      : options.normalizedWorkspaceDir.slice(1).split('/');
  const targetSegments =
    options.normalizedTarget === '/'
      ? []
      : options.normalizedTarget.slice(1).split('/');
  if (targetSegments.length < workspaceSegments.length) {
    return undefined;
  }
  for (let i = 0; i < workspaceSegments.length; i++) {
    if (
      targetSegments[i].toLowerCase() !== workspaceSegments[i].toLowerCase()
    ) {
      return undefined;
    }
  }
  return targetSegments.slice(workspaceSegments.length).join('/');
}

/**
 * Resolves a path requested by OpenCode against the sandbox `workDir`,
 * mapping OpenCode's virtual `workspaceDir` prefix onto the sandbox `workDir`.
 */
export function resolveSandboxWorkDirPath(options: {
  /**
   * Requested path (relative or absolute).
   */
  targetPath: string;

  /**
   * Absolute POSIX working directory of the sandbox session.
   */
  workDir: string;

  /**
   * Virtual workspace directory reported to OpenCode (defaults to `workDir`).
   */
  workspaceDir?: string;
}): string {
  if (options.targetPath.includes('\0')) {
    throw new Error('Path must not contain NUL bytes.');
  }
  const normalizedWorkDir = posix.resolve('/', options.workDir);
  const normalizedWorkspaceDir =
    options.workspaceDir != null
      ? posix.resolve('/', options.workspaceDir)
      : normalizedWorkDir;

  if (posix.isAbsolute(options.targetPath)) {
    const normalizedTarget = posix.resolve(options.targetPath);
    const relative = matchVirtualWorkspacePrefix({
      normalizedTarget,
      normalizedWorkspaceDir,
    });
    if (relative !== undefined) {
      return relative.length === 0
        ? normalizedWorkDir
        : posix.resolve(normalizedWorkDir, relative);
    }
    return normalizedTarget;
  }

  return posix.resolve(normalizedWorkDir, options.targetPath);
}

/**
 * Active sandbox handle lazily resolved on demand during a drive.
 */
export type OpenCodeSandboxAccessor = {
  /**
   * Returns the scoped sandbox session and its `workDir`.
   */
  getSandbox(): Promise<{
    readonly session: HarnessV2ScopedSandboxSession;
    readonly workDir: string;
  }>;

  /**
   * Abort signal for stopping in-flight sandbox operations.
   */
  getAbortSignal(): AbortSignal;
};

/**
 * Builds an OpenCode `Environment.Interface` whose `files` and `spawner` run
 * strictly inside the session's sandbox `workDir`.
 */
export function createOpenCodeSandboxEnvironment(options: {
  /**
   * Dynamically loaded OpenCode and Effect modules.
   */
  modules: OpenCodeModules;

  /**
   * Lazy sandbox accessor for the current drive.
   */
  accessor: OpenCodeSandboxAccessor;

  /**
   * Environment identifier for OpenCode.
   */
  id: Environment.ID;

  /**
   * Virtual workspace directory reported to OpenCode.
   */
  workspaceDir: string;
}): Environment.Interface {
  const { modules, accessor, workspaceDir } = options;
  const { Environment, Effect, Sink, Stream, ChildProcessSpawner } = modules;
  const encoder = new TextEncoder();

  const onSandbox = <T, E = Environment.Failed>(params: {
    path: string;
    work: (ctx: {
      workspace: SandboxWorkspace;
      workDir: string;
      resolvedPath: string;
      abortSignal: AbortSignal;
    }) => Promise<T>;
    mapError?: (error: unknown) => E | undefined;
  }): Effect.Effect<T, E | Environment.Failed> =>
    Effect.tryPromise({
      try: async () => {
        const { session, workDir } = await accessor.getSandbox();
        const abortSignal = accessor.getAbortSignal();
        const resolvedPath = resolveSandboxWorkDirPath({
          targetPath: params.path,
          workDir,
          workspaceDir,
        });
        return params.work({
          workspace: session.workspace,
          workDir,
          resolvedPath,
          abortSignal,
        });
      },
      catch: error =>
        params.mapError?.(error) ??
        new Environment.Failed({ path: params.path, cause: error }),
    });

  const errorCode = (error: unknown): string | undefined => {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      const code = (error as { code?: unknown }).code;
      return typeof code === 'string' ? code : undefined;
    }
    return undefined;
  };

  const toFileType = (
    type: string,
  ): 'file' | 'directory' | 'symlink' | 'other' =>
    type === 'file' || type === 'directory' || type === 'symlink'
      ? type
      : 'other';

  const overrides: Partial<Environment.Files> = {
    read: (filePath, range) =>
      onSandbox({
        path: filePath,
        work: async ({ workspace, resolvedPath, abortSignal }) => {
          const stat = await statSandboxPath({
            workspace,
            path: resolvedPath,
            abortSignal,
          });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          if (stat.type !== 'file') {
            throw Object.assign(new Error(stat.type), {
              code: 'EISDIR',
              actual: stat.type,
            });
          }
          if (range != null) {
            const stream = await workspace.readFile({
              path: resolvedPath,
              abortSignal,
            });
            if (stream == null) {
              throw Object.assign(new Error('not found'), { code: 'ENOENT' });
            }
            const bytes = await readRangeFromStream({
              stream,
              offset: range.offset,
              length: range.length,
              maxBytes: MAX_OPENCODE_READ_BYTES,
              path: filePath,
            });
            return {
              info: {
                type: 'file' as const,
                size: stat.size,
                mtimeMs: 0,
              },
              bytes,
            };
          }
          const bytes = await workspace.readBinaryFile({
            path: resolvedPath,
            abortSignal,
          });
          if (bytes == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          return {
            info: {
              type: 'file' as const,
              size: bytes.length,
              mtimeMs: 0,
            },
            bytes,
          };
        },
        mapError: error => {
          const code = errorCode(error);
          if (code === 'ENOENT') {
            return new Environment.NotFound({ path: filePath });
          }
          if (code === 'EISDIR') {
            const actual =
              typeof error === 'object' && error !== null && 'actual' in error
                ? String((error as { actual?: unknown }).actual ?? 'directory')
                : 'directory';
            return new Environment.WrongKind({
              path: filePath,
              actual: toFileType(actual),
            });
          }
        },
      }),

    write: (filePath, bytes) =>
      onSandbox({
        path: filePath,
        work: async ({ workspace, resolvedPath, abortSignal }) => {
          await workspace.writeFiles({
            files: [{ path: resolvedPath, content: bytes }],
            abortSignal,
          });
        },
      }),

    stat: filePath =>
      onSandbox({
        path: filePath,
        work: async ({ workspace, resolvedPath, abortSignal }) => {
          const stat = await statSandboxPath({
            workspace,
            path: resolvedPath,
            abortSignal,
          });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          return {
            type: toFileType(stat.type),
            size: stat.size,
            mtimeMs: 0,
          };
        },
        mapError: error =>
          errorCode(error) === 'ENOENT'
            ? new Environment.NotFound({ path: filePath })
            : undefined,
      }),

    list: dirPath =>
      onSandbox({
        path: dirPath,
        work: async ({ workspace, resolvedPath, abortSignal }) => {
          const stat = await statSandboxPath({
            workspace,
            path: resolvedPath,
            abortSignal,
          });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          if (stat.type !== 'directory') {
            throw Object.assign(new Error(stat.type), {
              code: 'ENOTDIR',
              actual: stat.type,
            });
          }
          const entries = await listSandboxDirectory({
            workspace,
            path: resolvedPath,
            abortSignal,
          });
          if (entries == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          return entries.map(entry => ({
            name: entry.name,
            type: toFileType(entry.type),
          }));
        },
        mapError: error => {
          const code = errorCode(error);
          if (code === 'ENOENT') {
            return new Environment.NotFound({ path: dirPath });
          }
          if (code === 'ENOTDIR') {
            const actual =
              typeof error === 'object' && error !== null && 'actual' in error
                ? String((error as { actual?: unknown }).actual ?? 'file')
                : 'file';
            return new Environment.WrongKind({
              path: dirPath,
              actual: toFileType(actual),
            });
          }
        },
      }),

    remove: filePath =>
      onSandbox({
        path: filePath,
        work: async ({ workspace, resolvedPath, abortSignal }) => {
          await deleteSandboxFile({
            workspace,
            path: resolvedPath,
            abortSignal,
          });
        },
      }),

    move: (from, to) =>
      onSandbox({
        path: from,
        work: async ({ workspace, workDir, resolvedPath, abortSignal }) => {
          const resolvedTo = resolveSandboxWorkDirPath({
            targetPath: to,
            workDir,
            workspaceDir,
          });
          const stat = await statSandboxPath({
            workspace,
            path: resolvedPath,
            abortSignal,
          });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          const result = await workspace.run({
            command: `mv -- ${shellQuote(resolvedPath)} ${shellQuote(resolvedTo)}`,
            workingDirectory: workDir,
            abortSignal,
          });
          if (result.exitCode !== 0) {
            throw new Error(
              result.stderr || `mv exited with ${result.exitCode}`,
            );
          }
        },
        mapError: error =>
          errorCode(error) === 'ENOENT'
            ? new Environment.NotFound({ path: from })
            : undefined,
      }),

    mkdir: dirPath =>
      onSandbox({
        path: dirPath,
        work: async ({ workspace, workDir, resolvedPath, abortSignal }) => {
          const result = await workspace.run({
            command: `mkdir -p -- ${shellQuote(resolvedPath)}`,
            workingDirectory: workDir,
            abortSignal,
          });
          if (result.exitCode !== 0) {
            throw new Error(
              result.stderr || `mkdir exited with ${result.exitCode}`,
            );
          }
        },
      }),

    append: (filePath, bytes) =>
      onSandbox({
        path: filePath,
        work: async ({ workspace, resolvedPath, abortSignal }) => {
          const existing = await workspace.readBinaryFile({
            path: resolvedPath,
            abortSignal,
          });
          const totalSize = (existing?.length ?? 0) + bytes.length;
          if (totalSize > MAX_OPENCODE_READ_BYTES) {
            throw new Error(
              `Sandbox file ${JSON.stringify(filePath)} append size (${totalSize} bytes) exceeds the maximum size of ${MAX_OPENCODE_READ_BYTES} bytes.`,
            );
          }
          const combined = existing == null ? bytes : new Uint8Array(totalSize);
          if (existing != null) {
            combined.set(existing, 0);
            combined.set(bytes, existing.length);
          }
          await workspace.writeFiles({
            files: [{ path: resolvedPath, content: combined }],
            abortSignal,
          });
        },
      }),
  };

  const spawner = ChildProcessSpawner.make(command =>
    Effect.suspend(() => {
      const commandAbort = new AbortController();
      const standard = command._tag === 'StandardCommand';
      const budget = { totalBytes: 0, overflowed: false };
      let spawnedProcess:
        | Awaited<ReturnType<SandboxWorkspace['spawn']>>
        | undefined;
      let running = true;

      const killProcess = () => {
        commandAbort.abort();
        if (spawnedProcess != null) {
          void Promise.resolve(spawnedProcess.kill()).catch(() => {});
        }
      };

      const startPromise: Promise<
        | {
            kind: 'spawned';
            process: Awaited<ReturnType<SandboxWorkspace['spawn']>>;
          }
        | {
            kind: 'fallback';
            exitCode: number;
            stderr: string;
          }
      > = (async () => {
        if (!standard) {
          running = false;
          return {
            kind: 'fallback',
            exitCode: 127,
            stderr: 'Pipelines of commands are not supported in the sandbox.\n',
          };
        }
        const { session, workDir } = await accessor.getSandbox();
        const abortSignal = AbortSignal.any([
          accessor.getAbortSignal(),
          commandAbort.signal,
        ]);
        const script = formatSandboxCommand({
          command: String(command.command),
          args: (command.args ?? []).map(String),
        });
        try {
          const cwd =
            typeof command.options?.cwd === 'string'
              ? resolveSandboxWorkDirPath({
                  targetPath: command.options.cwd,
                  workDir,
                  workspaceDir,
                })
              : workDir;
          const proc = await session.workspace.spawn({
            command: script,
            workingDirectory: cwd,
            env: buildSandboxCommandEnv({
              requested: command.options?.env as
                | Record<string, string | undefined>
                | undefined,
            }),
            abortSignal,
          });
          spawnedProcess = proc;
          if (commandAbort.signal.aborted) {
            void Promise.resolve(proc.kill()).catch(() => {});
          }
          return { kind: 'spawned', process: proc };
        } catch (error) {
          running = false;
          return {
            kind: 'fallback',
            exitCode: 124,
            stderr: `${error instanceof Error ? error.message : String(error)}\n`,
          };
        }
      })();
      startPromise.catch(() => {});

      const exitCodePromise = startPromise.then(async started => {
        if (started.kind === 'fallback') {
          return started.exitCode;
        }
        try {
          const result = await started.process.exited;
          return result.exitCode;
        } catch {
          return 124;
        } finally {
          running = false;
        }
      });
      exitCodePromise.catch(() => {});

      const stdout = Stream.unwrap(
        Effect.promise(async () => {
          const started = await startPromise;
          if (started.kind === 'fallback') {
            return Stream.empty;
          }
          return Stream.fromAsyncIterable(
            iterateBoundedStream({
              stream: started.process.stdout,
              budget,
              maxBytes: MAX_SHELL_OUTPUT_BYTES,
              onOverflow: killProcess,
            }),
            error => error as never,
          );
        }),
      );
      const stderr = Stream.unwrap(
        Effect.promise(async () => {
          const started = await startPromise;
          if (started.kind === 'fallback') {
            return Stream.make(encoder.encode(started.stderr));
          }
          return Stream.fromAsyncIterable(
            iterateBoundedStream({
              stream: started.process.stderr,
              budget,
              maxBytes: MAX_SHELL_OUTPUT_BYTES,
              onOverflow: killProcess,
            }),
            error => error as never,
          );
        }),
      );

      return Effect.succeed(
        ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.promise(() =>
            exitCodePromise.then(code => ChildProcessSpawner.ExitCode(code)),
          ),
          isRunning: Effect.sync(() => running),
          kill: () => Effect.sync(killProcess),
          stdin: Sink.drain,
          stdout,
          stderr,
          all: Stream.concat(stdout, stderr),
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
          unref: Effect.succeed(Effect.void),
        }),
      );
    }),
  );

  return Environment.make(
    options.id,
    { spawner, overrides },
    {
      path: posix,
      shell: 'bash',
      searchable: true,
    },
  );
}

const MAX_SUBMATCHES_PER_LINE = 64;

/**
 * Computes byte-offset submatches for a single matched line.
 *
 * Only runs linear-time literal matching on the host; regex patterns are
 * already matched inside the sandbox by `grep -E` and never compiled with
 * JavaScript's backtracking `RegExp` engine on the host.
 */
function findLineSubmatches(options: {
  /**
   * Line text returned by `grep`.
   */
  text: string;

  /**
   * Search pattern.
   */
  pattern: string;

  /**
   * Whether the pattern is a literal string.
   */
  literal?: boolean;

  /**
   * Whether matching is case-sensitive.
   */
  caseSensitive?: boolean;
}): Array<{
  /**
   * Matched substring.
   */
  readonly text: string;
  /**
   * Start character index.
   */
  readonly start: number;
  /**
   * End character index.
   */
  readonly end: number;
}> {
  const { text, pattern, literal = false, caseSensitive = true } = options;
  const submatches: Array<{
    readonly text: string;
    readonly start: number;
    readonly end: number;
  }> = [];

  if (!literal) {
    return submatches;
  }

  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? pattern : pattern.toLowerCase();
  if (needle.length === 0) return submatches;
  let pos = 0;
  while (
    pos <= haystack.length - needle.length &&
    submatches.length < MAX_SUBMATCHES_PER_LINE
  ) {
    const found = haystack.indexOf(needle, pos);
    if (found === -1) break;
    submatches.push({
      text: text.slice(found, found + needle.length),
      start: found,
      end: found + needle.length,
    });
    pos = found + needle.length;
  }
  return submatches;
}

/**
 * Wraps OpenCode's `Ripgrep.Interface` so that when `rg` is not installed in
 * the sandbox (e.g. minimal Linux/Node sandboxes), `grep`, `glob`, and `find`
 * transparently fall back to standard POSIX `grep` and `find` inside the
 * sandbox.
 */
export function wrapRipgrepWithSandboxFallback(options: {
  /**
   * Dynamically loaded OpenCode and Effect modules.
   */
  modules: OpenCodeModules;

  /**
   * Native `Ripgrep.Service` implementation.
   */
  service: Ripgrep.Interface;

  /**
   * Lazy sandbox accessor.
   */
  accessor: OpenCodeSandboxAccessor;

  /**
   * Virtual workspace directory reported to OpenCode.
   */
  workspaceDir: string;
}): Ripgrep.Interface {
  const { modules, service, accessor, workspaceDir } = options;
  const { Effect, Ripgrep } = modules;

  const listFilesInSandbox = async (params: {
    cwd: string;
    pattern: string;
    limit: number;
    hidden?: boolean;
    abortSignal?: AbortSignal;
  }) => {
    const { session, workDir } = await accessor.getSandbox();
    const abortSignal =
      params.abortSignal == null
        ? accessor.getAbortSignal()
        : AbortSignal.any([accessor.getAbortSignal(), params.abortSignal]);
    const resolvedCwd = resolveSandboxWorkDirPath({
      targetPath: params.cwd,
      workDir,
      workspaceDir,
    });
    const hiddenFilter = params.hidden ? '' : " ! -path '*/.*'";
    const result = await runBoundedSandboxCommand({
      workspace: session.workspace,
      command: `find . \\( -name .git -o -name node_modules \\) -prune -o -type f${hiddenFilter} -print 2>/dev/null | head -c ${MAX_SEARCH_OUTPUT_LENGTH}`,
      workingDirectory: resolvedCwd,
      maxOutputLength: MAX_SEARCH_OUTPUT_LENGTH,
      abortSignal,
    });
    if (result.exitCode !== 0 && result.stdout.length === 0) {
      throw new Error(result.stderr || `find exited with ${result.exitCode}`);
    }
    const matcher = createGlobMatcherV2({
      pattern: params.pattern,
      braceExpansion: true,
    });
    const entries: Entry[] = [];
    for (const rawLine of result.stdout.split('\n')) {
      if (matcher.isBudgetExceeded()) break;
      const trimmed = rawLine.trim();
      if (trimmed.length === 0) continue;
      const relative = trimmed.startsWith('./') ? trimmed.slice(2) : trimmed;
      if (
        matcher.match({ path: relative }) ||
        matcher.match({ path: posix.basename(relative) })
      ) {
        entries.push({ path: relative as never, type: 'file' });
        if (entries.length >= params.limit) break;
      }
    }
    return entries;
  };

  const grepInSandbox = async (params: Ripgrep.GrepInput) => {
    const { session, workDir } = await accessor.getSandbox();
    const abortSignal =
      params.signal == null
        ? accessor.getAbortSignal()
        : AbortSignal.any([accessor.getAbortSignal(), params.signal]);
    const resolvedCwd = resolveSandboxWorkDirPath({
      targetPath: params.cwd,
      workDir,
      workspaceDir,
    });
    const grepFlags = ['-n', params.literal ? '-F' : '-E'];
    if (params.caseSensitive === false) {
      grepFlags.push('-i');
    }
    const grepCmd = [
      'grep',
      ...grepFlags.map(flag => shellQuote(flag)),
      '-e',
      shellQuote(params.pattern),
    ].join(' ');
    let command: string;
    if (params.file != null && params.file.length > 0) {
      const resolvedFile = posix.isAbsolute(params.file)
        ? resolveSandboxWorkDirPath({
            targetPath: params.file,
            workDir,
            workspaceDir,
          })
        : resolveSandboxWorkDirPath({
            targetPath: posix.resolve(resolvedCwd, params.file),
            workDir,
          });
      const relativeFile = posix.relative(resolvedCwd, resolvedFile) || '.';
      command = `${grepCmd} -- ${shellQuote(relativeFile)} /dev/null`;
    } else {
      const includeClause =
        params.include != null && params.include.length > 0
          ? ` -name ${shellQuote(params.include)}`
          : '';
      command = `find . \\( -name .git -o -name node_modules \\) -prune -o -type f${includeClause} -exec ${grepCmd} /dev/null {} +`;
    }

    const result = await runBoundedSandboxCommand({
      workspace: session.workspace,
      command: `${command} 2>/dev/null | head -c ${MAX_SEARCH_OUTPUT_LENGTH}`,
      workingDirectory: resolvedCwd,
      maxOutputLength: MAX_SEARCH_OUTPUT_LENGTH,
      abortSignal,
    });
    if (result.exitCode === 1) {
      return [];
    }
    if (result.exitCode !== 0 && result.stdout.length === 0) {
      throw new Error(result.stderr || `grep exited with ${result.exitCode}`);
    }

    const matches: Match[] = [];

    for (const rawLine of result.stdout.split('\n')) {
      if (rawLine.length === 0) continue;
      const firstColon = rawLine.indexOf(':');
      if (firstColon <= 0) continue;
      const secondColon = rawLine.indexOf(':', firstColon + 1);
      if (secondColon <= firstColon + 1) continue;
      const rawPath = rawLine.slice(0, firstColon);
      const lineNumber = Number(rawLine.slice(firstColon + 1, secondColon));
      if (!Number.isInteger(lineNumber) || lineNumber < 1) continue;
      const text = rawLine.slice(secondColon + 1);
      const relativePath = rawPath.startsWith('./')
        ? rawPath.slice(2)
        : rawPath;
      matches.push({
        entry: { path: relativePath as never, type: 'file' },
        line: lineNumber,
        offset: 0,
        text,
        submatches: findLineSubmatches({
          text,
          pattern: params.pattern,
          literal: params.literal,
          caseSensitive: params.caseSensitive,
        }),
      });
      if (matches.length >= params.limit) break;
    }

    return matches;
  };

  return Ripgrep.Service.of({
    find: input =>
      service.find(input).pipe(
        Effect.catch(() =>
          Effect.tryPromise({
            try: async () => {
              const entries = await listFilesInSandbox({
                cwd: input.cwd,
                pattern: input.pattern,
                limit: input.limit,
                hidden: input.hidden,
                abortSignal: input.signal,
              });
              return entries;
            },
            catch: cause =>
              new Ripgrep.Error({
                message: `Unable to find files matching ${input.pattern}`,
                cause,
              }),
          }),
        ),
      ),
    glob: input =>
      service.glob(input).pipe(
        Effect.catch(() =>
          Effect.tryPromise({
            try: () =>
              listFilesInSandbox({
                cwd: input.cwd,
                pattern: input.pattern,
                limit: input.limit,
                hidden: input.hidden,
                abortSignal: input.signal,
              }),
            catch: cause =>
              new Ripgrep.Error({
                message: `Unable to glob for ${input.pattern}`,
                cause,
              }),
          }),
        ),
      ),
    grep: input =>
      service.grep(input).pipe(
        Effect.catchTag('Ripgrep.Error', () =>
          Effect.tryPromise({
            try: () => grepInSandbox(input),
            catch: cause =>
              new Ripgrep.Error({
                message: `Unable to grep for ${input.pattern}`,
                cause,
              }),
          }),
        ),
      ),
  });
}
