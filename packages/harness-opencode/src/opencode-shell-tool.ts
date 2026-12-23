import {
  buildSandboxCommandEnv,
  resolveSandboxWorkDirPath,
  type OpenCodeSandboxAccessor,
} from './opencode-sandbox';

const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Runs a command of OpenCode's built-in shell tool in the sandbox.
 *
 * OpenCode's own shell tool streams command output to a file on the host
 * through Node's `fs`, which the adapter must not touch. The command runs
 * through the sandbox session instead, and its output stays in memory,
 * bounded by the session's `run()` output limit. stdout and stderr are
 * combined into one output, which is `(no output)` when empty. Like OpenCode's
 * shell tool, a nonzero exit code adds an `Exit code: N` notice, and a command
 * still running after its timeout (two minutes by default) is stopped with a
 * timeout notice.
 *
 * Throws for invalid input, and when the tool call or the turn is aborted.
 */
export async function executeOpenCodeShellTool(options: {
  /**
   * Lazy sandbox accessor for the current drive.
   */
  accessor: OpenCodeSandboxAccessor;

  /**
   * Virtual workspace directory reported to OpenCode.
   */
  workspaceDir: string;

  /**
   * OpenCode session ID, exposed to the command as `OPENCODE_SESSION_ID`.
   */
  sessionId: string;

  /**
   * Tool input given by the model.
   */
  input: unknown;

  /**
   * Aborts the command.
   */
  abortSignal: AbortSignal;
}) {
  const { accessor, workspaceDir, sessionId, input, abortSignal } = options;
  if (typeof input !== 'object' || input === null) {
    throw new Error('Shell tool input must be an object.');
  }
  const { command, workdir, timeout } = input as Record<string, unknown>;
  if (typeof command !== 'string') {
    throw new Error('Shell tool input `command` must be a string.');
  }
  if (workdir !== undefined && typeof workdir !== 'string') {
    throw new Error('Shell tool input `workdir` must be a string.');
  }
  if (
    timeout !== undefined &&
    (typeof timeout !== 'number' ||
      !Number.isSafeInteger(timeout) ||
      timeout < 0)
  ) {
    throw new Error(
      'Shell tool input `timeout` must be a non-negative integer.',
    );
  }
  const timeoutMs = timeout || DEFAULT_TIMEOUT_MS;

  const { session, workDir } = await accessor.getSandbox();
  const turnSignal = accessor.getAbortSignal();
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const startedAt = Date.now();

  let result: { exitCode: number; stdout: string; stderr: string } | undefined;
  try {
    result = await session.run({
      command,
      workingDirectory:
        workdir === undefined
          ? workDir
          : resolveSandboxWorkDirPath({
              targetPath: workdir,
              workDir,
              workspaceDir,
            }),
      env: buildSandboxCommandEnv({
        requested: { OPENCODE_SESSION_ID: sessionId },
      }),
      abortSignal: AbortSignal.any([abortSignal, turnSignal, timeoutSignal]),
    });
  } catch (error) {
    if (!timeoutSignal.aborted) throw error;
  }
  abortSignal.throwIfAborted();
  turnSignal.throwIfAborted();
  const timedOut = timeoutSignal.aborted;

  const stdout = result?.stdout ?? '';
  const stderr = result?.stderr ?? '';
  const separator =
    stdout.length > 0 && stderr.length > 0 && !stdout.endsWith('\n')
      ? '\n'
      : '';
  const output = `${stdout}${separator}${stderr}`;
  const exitCode = timedOut || result == null ? null : result.exitCode;
  const notice = timedOut
    ? `Command timed out after ${timeoutMs / 1000} seconds. If it needs longer and isn't waiting for input, rerun with a larger timeout.`
    : exitCode === 0
      ? undefined
      : `Exit code: ${exitCode}`;
  return {
    output: {
      output,
      exitCode,
      wallTimeSeconds: (Date.now() - startedAt) / 1000,
      truncated: false,
    },
    content: [output || '(no output)', ...(notice == null ? [] : [notice])].map(
      text => ({ type: 'text' as const, text }),
    ),
  };
}
