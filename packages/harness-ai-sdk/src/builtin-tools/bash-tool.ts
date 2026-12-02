import { jsonSchema } from '@ai-sdk/provider-utils';
import { InvalidArgumentError } from 'ai';
import type { AiSdkBuiltinToolDefinition } from '../ai-sdk-harness';

/**
 * Input of a `bash` built-in tool call.
 */
export type BashToolInput = {
  /**
   * The Bash command or script to execute.
   */
  readonly command: string;
};

/**
 * Output of a `bash` built-in tool call.
 */
export type BashToolOutput = {
  /**
   * Standard output captured from the command.
   */
  readonly stdout: string;

  /**
   * Standard error captured from the command.
   */
  readonly stderr: string;

  /**
   * Process exit code.
   */
  readonly exitCode: number;
};

const BASH_INPUT_SCHEMA = jsonSchema<BashToolInput>({
  type: 'object',
  properties: {
    command: {
      type: 'string',
      description: 'The Bash command or script to execute.',
    },
  },
  required: ['command'],
  additionalProperties: false,
});

const BASH_OUTPUT_SCHEMA = jsonSchema<BashToolOutput>({
  type: 'object',
  properties: {
    stdout: { type: 'string' },
    stderr: { type: 'string' },
    exitCode: { type: 'number' },
  },
  required: ['stdout', 'stderr', 'exitCode'],
  additionalProperties: false,
});

/**
 * Truncates command output to `maxLength` characters and appends a notice when
 * characters were omitted.
 */
function limitOutput(options: {
  /**
   * Output text captured from the command.
   */
  output: string;

  /**
   * Maximum number of characters to retain.
   */
  maxLength: number;

  /**
   * Original stream length before sandbox-side truncation, if known.
   */
  totalLength?: number;
}): string {
  const { output, maxLength, totalLength = output.length } = options;
  if (totalLength <= maxLength) {
    return output;
  }

  /*
   * Copy prefixes returned by older or custom sandboxes, which may not
   * support bounded output and can return a substring backed by a large string.
   */
  const prefix = output.slice(0, maxLength).split('').join('');
  return `${prefix}\n[Output truncated: ${totalLength - maxLength} characters omitted.]`;
}

/*
 * This bash tool implementation is copied from `packages/tool-bash/src/bash-tool.ts`
 * with `sandbox` and `workingDirectory` removed from the factory parameters so it
 * reads `options.experimental_sandbox` at execution time instead.
 *
 * `@ai-sdk/tool-bash`'s `createBashTool` currently has a design flaw for harnesses:
 * it is async and requires binding a single `SandboxSession` (and optional
 * `workingDirectory`) up front at tool-definition time, rather than reading the
 * per-session `experimental_sandbox` passed by AI SDK into `execute(input, options)`.
 * Once `@ai-sdk/tool-bash` is updated to support `experimental_sandbox` at execution
 * time, this implementation should be replaced with `@ai-sdk/tool-bash`.
 */

/**
 * Creates the built-in `bash` tool backed by the session's `experimental_sandbox`.
 */
export function createAiSdkBashTool(options?: {
  /**
   * Maximum characters retained from each output stream before appending a
   * truncation notice. Defaults to 30,000.
   */
  readonly maxOutputLength?: number;

  /**
   * Optional timeout in milliseconds for each command execution.
   */
  readonly timeout?: number;
}): AiSdkBuiltinToolDefinition<BashToolInput, BashToolOutput> {
  const maxOutputLength = options?.maxOutputLength ?? 30_000;
  const timeout = options?.timeout;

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

  return {
    type: 'function',
    description:
      'Run Bash commands in the sandbox. ' +
      "Commands run in the session's working directory. " +
      'Use ls to discover files and commands such as cat, grep, sort, awk, ' +
      'and jq to inspect and transform them. Pipes and redirections are supported. ' +
      'Returns stdout, stderr, and exitCode; long output is truncated.',
    inputSchema: BASH_INPUT_SCHEMA,
    outputSchema: BASH_OUTPUT_SCHEMA,
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => input.command,
    },
    execute: async ({ command }, { abortSignal, experimental_sandbox }) => {
      if (experimental_sandbox == null) {
        throw new Error(
          'Cannot run bash tool without an experimental_sandbox session.',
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

      const { stdout, stderr, exitCode, stdoutLength, stderrLength } =
        await experimental_sandbox.run({
          command,
          abortSignal: commandSignal,
          maxOutputLength,
        });

      return {
        stdout: limitOutput({
          output: stdout,
          maxLength: maxOutputLength,
          totalLength: stdoutLength,
        }),
        stderr: limitOutput({
          output: stderr,
          maxLength: maxOutputLength,
          totalLength: stderrLength,
        }),
        exitCode,
      };
    },
  };
}
