import type { AiSdkBuiltinToolDefinition } from '../ai-sdk-harness';
import {
  createAiSdkBashTool,
  type BashToolInput,
  type BashToolOutput,
} from './bash-tool';
import {
  createAiSdkReadFileTool,
  type ReadFileToolInput,
  type ReadFileToolOutput,
} from './read-file-tool';
import {
  createAiSdkWriteFileTool,
  type WriteFileToolInput,
  type WriteFileToolOutput,
} from './write-file-tool';

export type {
  BashToolInput,
  BashToolOutput,
  ReadFileToolInput,
  ReadFileToolOutput,
  WriteFileToolInput,
  WriteFileToolOutput,
};

/**
 * Ready-made set of essential sandbox-backed built-in tools (`bash`,
 * `readFile`, and `writeFile`) to pass into `createAiSdk({ tools })`.
 */
export type AiSdkDefaultBuiltinTools = {
  /**
   * Executes Bash commands in the session's sandbox.
   */
  readonly bash: AiSdkBuiltinToolDefinition<BashToolInput, BashToolOutput>;

  /**
   * Reads text files from the session's sandbox.
   */
  readonly readFile: AiSdkBuiltinToolDefinition<
    ReadFileToolInput,
    ReadFileToolOutput
  >;

  /**
   * Creates or overwrites files in the session's sandbox.
   */
  readonly writeFile: AiSdkBuiltinToolDefinition<
    WriteFileToolInput,
    WriteFileToolOutput
  >;
};

/**
 * Creates a ready-made set of sandbox-backed built-in tools (`bash`,
 * `readFile`, and `writeFile`) for `createAiSdk({ tools })`.
 *
 * @example
 * ```ts
 * import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
 * import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
 *
 * const harness = createAiSdk({
 *   tools: createAiSdkBuiltinTools(),
 * });
 * ```
 */
export function createAiSdkBuiltinTools(): AiSdkDefaultBuiltinTools {
  return {
    bash: createAiSdkBashTool(),
    readFile: createAiSdkReadFileTool(),
    writeFile: createAiSdkWriteFileTool(),
  };
}
