import {
  InvalidArgumentError,
  tool,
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

  // Also copy prefixes returned by older or custom sandboxes, which may not
  // support bounded output and can return a substring backed by a large string.
  const prefix = output.slice(0, maxLength).split('').join('');
  return `${prefix}\n[Output truncated: ${totalLength - maxLength} characters omitted.]`;
}

/**
 * Create a provider-independent bash tool that uses the sandbox supplied through
 * `experimental_sandbox` at execution time.
 *
 * The caller owns the sandbox's lifecycle. Tools using the same session share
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
    description: ({ experimental_sandbox: sandbox }) =>
      'Run Bash commands in the sandbox. ' +
      (workingDirectory !== undefined
        ? `Every command starts in ${workingDirectory}. `
        : "Commands run in the sandbox's default working directory. ") +
      'Use ls to discover files and commands such as cat, grep, sort, awk, ' +
      'and jq to inspect and transform them. Pipes and redirections are supported. ' +
      'Returns stdout, stderr, and exitCode; long output is truncated.' +
      (sandbox != null ? `\n${sandbox.description}` : ''),
    inputSchema,
    outputSchema,
    execute: async (
      { command },
      { abortSignal, experimental_sandbox: sandbox },
    ) => {
      if (sandbox == null) {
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
        const directoryResult = await sandbox.run({
          command: `mkdir -p -- '${workingDirectory.replace(/'/g, "'\\''")}'`,
          abortSignal: commandSignal,
          maxOutputLength,
        });
        if (directoryResult.exitCode !== 0) {
          throw new Error(
            `Failed to create working directory: ${directoryResult.stderr}`,
          );
        }
      }

      const { stdout, stderr, exitCode, stdoutLength, stderrLength } =
        await sandbox.run({
          command,
          ...(workingDirectory !== undefined ? { workingDirectory } : {}),
          abortSignal: commandSignal,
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
