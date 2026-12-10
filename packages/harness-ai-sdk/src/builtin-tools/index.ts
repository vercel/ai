import {
  HARNESS_V2_QUESTIONS_TOOL,
  harnessV2QuestionsToolInputSchema,
  harnessV2QuestionsToolOutputSchema,
  type HarnessV2QuestionsToolInput,
  type HarnessV2QuestionsToolOutput,
} from '@ai-sdk/harness';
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
 * Ready-made set of essential built-in tools (`bash`, `readFile`, `writeFile`,
 * and `askUserQuestions`) to pass into `createAiSdk({ tools })`.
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

  /**
   * Asks the user one or more structured questions (client-executed).
   */
  readonly askUserQuestions: AiSdkBuiltinToolDefinition<
    HarnessV2QuestionsToolInput,
    HarnessV2QuestionsToolOutput
  >;
};

/**
 * Creates a ready-made set of built-in tools (`bash`, `readFile`, `writeFile`,
 * and `askUserQuestions`) for `createAiSdk({ tools })`.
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
    askUserQuestions: {
      type: 'function',
      description: HARNESS_V2_QUESTIONS_TOOL.description,
      inputSchema: harnessV2QuestionsToolInputSchema,
      outputSchema: harnessV2QuestionsToolOutputSchema,
      replay: HARNESS_V2_QUESTIONS_TOOL.replay,
    },
  };
}
