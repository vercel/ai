import type { FunctionTool } from '@ai-sdk/provider-utils';
import { createBashTool } from '@ai-sdk/tool-bash';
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

/**
 * Creates the built-in `bash` tool backed by `@ai-sdk/tool-bash`, reading
 * `options.experimental_sandbox` at execution and description resolution time.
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
  const bashTool = createBashTool(options) as FunctionTool<
    BashToolInput,
    BashToolOutput
  >;

  return {
    ...bashTool,
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => input.command,
    },
  };
}
