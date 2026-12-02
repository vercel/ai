import { posix } from 'node:path';
import { shellQuote } from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type { Environment } from '@opencode/core/environment/index';
import type { Effect } from 'effect';
import type { OpenCodeBuiltinToolName } from './opencode-builtin-tools';
import type { OpenCodeModules } from './opencode-loader';

/**
 * Regex matching OpenCode's host-path truncation suffix in tool output.
 */
export const SAVED_OUTPUT_PATTERN = /; full output saved to [^\]\n]+\]/g;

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
 * Resolves a path requested by OpenCode against the sandbox `workDir`,
 * mapping OpenCode's virtual `workspaceDir` prefix onto the sandbox `workDir`
 * and rejecting paths that escape `workDir`.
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
  const normalizedWorkDir = posix.resolve('/', options.workDir);
  const normalizedWorkspaceDir =
    options.workspaceDir != null
      ? posix.resolve('/', options.workspaceDir)
      : normalizedWorkDir;

  let resolved: string;
  if (posix.isAbsolute(options.targetPath)) {
    const normalizedTarget = posix.resolve(options.targetPath);
    const virtualPrefix =
      normalizedWorkspaceDir === '/' ? '/' : `${normalizedWorkspaceDir}/`;
    if (
      normalizedWorkspaceDir !== normalizedWorkDir &&
      (normalizedTarget === normalizedWorkspaceDir ||
        normalizedTarget.startsWith(virtualPrefix))
    ) {
      const relative = posix.relative(normalizedWorkspaceDir, normalizedTarget);
      resolved =
        relative.length === 0
          ? normalizedWorkDir
          : posix.resolve(normalizedWorkDir, relative);
    } else {
      resolved = normalizedTarget;
    }
  } else {
    resolved = posix.resolve(normalizedWorkDir, options.targetPath);
  }

  const prefix = normalizedWorkDir === '/' ? '/' : `${normalizedWorkDir}/`;
  if (resolved !== normalizedWorkDir && !resolved.startsWith(prefix)) {
    throw new Error(
      `Path "${options.targetPath}" is outside the workspace directory "${normalizedWorkDir}".`,
    );
  }
  return resolved;
}

/**
 * Active sandbox handle lazily resolved on demand during a drive.
 */
export type OpenCodeSandboxAccessor = {
  /**
   * Returns the sandbox session and its `workDir`.
   */
  getSandbox(): Promise<{
    readonly session: SandboxSession;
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
      session: SandboxSession;
      workDir: string;
      resolvedPath: string;
      abortSignal: AbortSignal;
    }) => Promise<T>;
    mapError?: (error: unknown) => E | undefined;
  }): Effect.Effect<T, E | Environment.Failed> =>
    Effect.tryPromise({
      try: async () => {
        const { session, workDir } = await accessor.getSandbox();
        const resolvedPath = resolveSandboxWorkDirPath({
          targetPath: params.path,
          workDir,
          workspaceDir,
        });
        return params.work({
          session,
          workDir,
          resolvedPath,
          abortSignal: accessor.getAbortSignal(),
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
        work: async ({ session, resolvedPath, abortSignal }) => {
          const stat = await session.stat({ path: resolvedPath, abortSignal });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          if (stat.type !== 'file') {
            throw Object.assign(new Error(stat.type), {
              code: 'EISDIR',
              actual: stat.type,
            });
          }
          const bytes = await session.readBinaryFile({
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
            bytes:
              range == null
                ? bytes
                : bytes.subarray(range.offset, range.offset + range.length),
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
          return undefined;
        },
      }),

    write: (filePath, bytes) =>
      onSandbox({
        path: filePath,
        work: async ({ session, resolvedPath, abortSignal }) => {
          await session.writeBinaryFile({
            path: resolvedPath,
            content: bytes,
            abortSignal,
          });
        },
      }),

    stat: filePath =>
      onSandbox({
        path: filePath,
        work: async ({ session, resolvedPath, abortSignal }) => {
          const stat = await session.stat({ path: resolvedPath, abortSignal });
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
        work: async ({ session, resolvedPath, abortSignal }) => {
          const stat = await session.stat({ path: resolvedPath, abortSignal });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          if (stat.type !== 'directory') {
            throw Object.assign(new Error(stat.type), {
              code: 'ENOTDIR',
              actual: stat.type,
            });
          }
          const entries = await session.listDirectory({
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
          return undefined;
        },
      }),

    remove: filePath =>
      onSandbox({
        path: filePath,
        work: async ({ session, resolvedPath, abortSignal }) => {
          await session.deleteFile({ path: resolvedPath, abortSignal });
        },
      }),

    move: (from, to) =>
      onSandbox({
        path: from,
        work: async ({ session, workDir, resolvedPath, abortSignal }) => {
          const resolvedTo = resolveSandboxWorkDirPath({
            targetPath: to,
            workDir,
            workspaceDir,
          });
          const stat = await session.stat({ path: resolvedPath, abortSignal });
          if (stat == null) {
            throw Object.assign(new Error('not found'), { code: 'ENOENT' });
          }
          const result = await session.run({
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
        work: async ({ session, workDir, resolvedPath, abortSignal }) => {
          const result = await session.run({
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
        work: async ({ session, resolvedPath, abortSignal }) => {
          const existing = await session.readBinaryFile({
            path: resolvedPath,
            abortSignal,
          });
          const combined =
            existing == null
              ? bytes
              : new Uint8Array(existing.length + bytes.length);
          if (existing != null) {
            combined.set(existing, 0);
            combined.set(bytes, existing.length);
          }
          await session.writeBinaryFile({
            path: resolvedPath,
            content: combined,
            abortSignal,
          });
        },
      }),
  };

  const spawner = ChildProcessSpawner.make(command =>
    Effect.suspend(() => {
      const commandAbort = new AbortController();
      const standard = command._tag === 'StandardCommand';
      const runPromise: Promise<{
        exitCode: number;
        stdout: string;
        stderr: string;
      }> = (async () => {
        if (!standard) {
          return {
            exitCode: 127,
            stdout: '',
            stderr: 'Pipelines of commands are not supported in the sandbox.\n',
          };
        }
        const { session, workDir } = await accessor.getSandbox();
        const cwd =
          typeof command.options?.cwd === 'string'
            ? resolveSandboxWorkDirPath({
                targetPath: command.options.cwd,
                workDir,
                workspaceDir,
              })
            : workDir;
        const script = formatSandboxCommand({
          command: String(command.command),
          args: (command.args ?? []).map(String),
        });
        const abortSignal = AbortSignal.any([
          accessor.getAbortSignal(),
          commandAbort.signal,
        ]);
        try {
          return await session.run({
            command: script,
            workingDirectory: cwd,
            env: buildSandboxCommandEnv({
              requested: command.options?.env as
                | Record<string, string | undefined>
                | undefined,
            }),
            abortSignal,
          });
        } catch (error) {
          return {
            exitCode: 124,
            stdout: '',
            stderr: `${error instanceof Error ? error.message : String(error)}\n`,
          };
        }
      })();
      runPromise.catch(() => {});

      let running = true;
      void runPromise.finally(() => {
        running = false;
      });

      const stdout = Stream.fromEffect(
        Effect.promise(() => runPromise.then(r => encoder.encode(r.stdout))),
      );
      const stderr = Stream.fromEffect(
        Effect.promise(() => runPromise.then(r => encoder.encode(r.stderr))),
      );

      return Effect.succeed(
        ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.promise(() =>
            runPromise.then(r => ChildProcessSpawner.ExitCode(r.exitCode)),
          ),
          isRunning: Effect.sync(() => running),
          kill: () =>
            Effect.sync(() => {
              commandAbort.abort();
            }),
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
    },
  );
}
