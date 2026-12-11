import {
  InvalidArgumentError,
  tool,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
  type Tool,
  type ToolExecuteFunction,
} from 'ai';
import { posix } from 'node:path';
import { z } from 'zod/v4';

const inputSchema = z.object({
  command: z.string().describe('The Bash command or script to execute.'),
});

const outputSchema = z.object({
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number(),
});

type BashInput = z.infer<typeof inputSchema>;

type BashOutput = z.infer<typeof outputSchema>;

function limitOutput(
  output: string,
  maxLength: number,
  totalLength = output.length,
): string {
  if (totalLength <= maxLength) {
    return output;
  }

  const prefix = output.slice(0, maxLength).split('').join('');
  return `${prefix}\n[Output truncated: ${totalLength - maxLength} characters omitted.]`;
}

async function captureBoundedText(
  stream: ReadableStream<Uint8Array>,
  maxLength: number,
): Promise<{ text: string; length: number }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let text = '';
  let length = 0;

  const append = (chunk: string) => {
    if (chunk.length === 0) return;
    length += chunk.length;
    const remaining = maxLength - text.length;
    if (remaining > 0) {
      text += chunk.slice(0, remaining).split('').join('');
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value != null && value.byteLength > 0) {
        append(decoder.decode(value, { stream: true }));
      }
    }
    append(decoder.decode());
  } finally {
    reader.releaseLock();
  }

  return { text, length };
}

async function runBounded({
  workspace,
  command,
  workingDirectory,
  abortSignal,
  callerAbortSignal,
  maxOutputLength,
}: {
  workspace: SandboxWorkspace;
  command: string;
  workingDirectory?: string;
  abortSignal?: AbortSignal;
  callerAbortSignal?: AbortSignal;
  maxOutputLength: number;
}): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
  stdoutLength: number;
  stderrLength: number;
}> {
  callerAbortSignal?.throwIfAborted();
  abortSignal?.throwIfAborted();
  const proc = await workspace.spawn({
    command,
    ...(workingDirectory !== undefined ? { workingDirectory } : {}),
    abortSignal,
    stdin: 'ignore',
  });

  const [stdout, stderr, { exitCode }] = await Promise.all([
    captureBoundedText(proc.stdout, maxOutputLength),
    captureBoundedText(proc.stderr, maxOutputLength),
    proc.exited,
  ]);

  callerAbortSignal?.throwIfAborted();

  return {
    exitCode,
    stdout: stdout.text,
    stderr: stderr.text,
    stdoutLength: stdout.length,
    stderrLength: stderr.length,
  };
}

/**
 * Create a provider-independent bash tool that uses the sandbox workspace
 * supplied through `experimental_sandbox` (exposed to tools as
 * `experimental_sandboxWorkspace`) at execution time.
 *
 * The caller owns the sandbox's lifecycle. Tools using the same sandbox share
 * its files. Available commands and persistence depend on the sandbox.
 * Creating the tool does not require a sandbox or execute any commands.
 *
 * @param workingDirectory - Optional absolute starting directory for every
 * command, created if needed. When omitted, uses the sandbox's default directory.
 * @param maxOutputLength - Maximum characters retained from each output stream
 * before appending a truncation notice. Defaults to 30,000.
 * @param timeout - Optional timeout in milliseconds for each command execution.
 * Cancellation is forwarded to the sandbox along with the caller's abort signal.
 */
export function createBashTool({
  workingDirectory,
  maxOutputLength = 30_000,
  timeout,
}: {
  workingDirectory?: string;
  maxOutputLength?: number;
  timeout?: number;
} = {}): Tool<BashInput, BashOutput, {}> & {
  execute: ToolExecuteFunction<BashInput, BashOutput, {}>;
} {
  if (
    timeout !== undefined &&
    (!Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647)
  ) {
    throw new InvalidArgumentError({
      parameter: 'timeout',
      value: timeout,
      message: 'Must be an integer between 1 and 2147483647 milliseconds.',
    });
  }

  if (!Number.isSafeInteger(maxOutputLength) || maxOutputLength < 1) {
    throw new InvalidArgumentError({
      parameter: 'maxOutputLength',
      value: maxOutputLength,
      message: 'Must be a positive safe integer.',
    });
  }

  if (workingDirectory !== undefined && !posix.isAbsolute(workingDirectory)) {
    throw new InvalidArgumentError({
      parameter: 'workingDirectory',
      value: workingDirectory,
      message: 'Must be an absolute path in the sandbox.',
    });
  }

  if (workingDirectory !== undefined) {
    workingDirectory = posix.normalize(workingDirectory);
  }

  return tool<BashInput, BashOutput, {}>({
    description:
      'Run Bash commands in the sandbox. ' +
      (workingDirectory !== undefined
        ? `Every command starts in ${workingDirectory}. `
        : "Commands run in the sandbox's default working directory. ") +
      'Use ls to discover files and commands such as cat, grep, sort, awk, ' +
      'and jq to inspect and transform them. Pipes and redirections are supported. ' +
      'Returns stdout, stderr, and exitCode; long output is truncated.',
    inputSchema,
    outputSchema,
    execute: async (
      { command },
      { abortSignal, experimental_sandboxWorkspace: workspace },
    ) => {
      if (workspace == null) {
        throw new Error(
          'Bash tool requires a sandbox. Pass experimental_sandbox to the agent or generation call.',
        );
      }

      const timeoutSignal =
        timeout === undefined ? undefined : AbortSignal.timeout(timeout);
      const commandSignal =
        timeoutSignal === undefined
          ? abortSignal
          : abortSignal === undefined
            ? timeoutSignal
            : AbortSignal.any([abortSignal, timeoutSignal]);

      if (workingDirectory !== undefined) {
        const directoryResult = await runBounded({
          workspace,
          command: `mkdir -p -- '${workingDirectory.replace(/'/g, "'\\''")}'`,
          abortSignal: commandSignal,
          callerAbortSignal: abortSignal,
          maxOutputLength,
        });
        if (directoryResult.exitCode !== 0) {
          throw new Error(
            `Failed to create working directory: ${directoryResult.stderr}`,
          );
        }
      }

      const { stdout, stderr, exitCode, stdoutLength, stderrLength } =
        await runBounded({
          workspace,
          command,
          ...(workingDirectory !== undefined ? { workingDirectory } : {}),
          abortSignal: commandSignal,
          callerAbortSignal: abortSignal,
          maxOutputLength,
        });

      return {
        stdout: limitOutput(stdout, maxOutputLength, stdoutLength),
        stderr: limitOutput(stderr, maxOutputLength, stderrLength),
        exitCode,
      };
    },
  });
}
