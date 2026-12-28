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
  createAiSdkToolSearchTool,
  type AiSdkToolSearchFunction,
  type AiSdkToolSearchOptions,
  type ToolSearchToolInput,
  type ToolSearchToolOutput,
} from './tool-search-tool';
import {
  createAiSdkWriteFileTool,
  type WriteFileToolInput,
  type WriteFileToolOutput,
} from './write-file-tool';

export { createAiSdkToolSearchTool };
export type {
  AiSdkToolSearchFunction,
  AiSdkToolSearchOptions,
  BashToolInput,
  BashToolOutput,
  ReadFileToolInput,
  ReadFileToolOutput,
  ToolSearchToolInput,
  ToolSearchToolOutput,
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
 * Options for `createAiSdkBuiltinTools()`.
 */
export type AiSdkBuiltinToolsOptions = {
  /**
   * Include the built-in `toolSearch` tool to enable `deferLoading` on host
   * tools and MCP servers. Pass `true` for default settings or an options
   * object to customize `search` or `maxResults`.
   */
  readonly toolSearch?: boolean | AiSdkToolSearchOptions;
};

/**
 * Creates a ready-made set of built-in tools (`bash`, `readFile`, `writeFile`,
 * and `askUserQuestions`, plus optional `toolSearch`) for
 * `createAiSdk({ tools })`.
 *
 * @example
 * ```ts
 * import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
 * import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
 *
 * const harness = createAiSdk({
 *   tools: createAiSdkBuiltinTools({ toolSearch: true }),
 * });
 * ```
 */
export function createAiSdkBuiltinTools(): AiSdkDefaultBuiltinTools;
/**
 * Creates the default built-in tools together with `toolSearch`.
 */
export function createAiSdkBuiltinTools(options: {
  readonly toolSearch: true | AiSdkToolSearchOptions;
}): AiSdkDefaultBuiltinTools & {
  readonly toolSearch: AiSdkBuiltinToolDefinition<
    ToolSearchToolInput,
    ToolSearchToolOutput
  >;
};
/**
 * Creates the default built-in tools with optional `toolSearch`.
 */
export function createAiSdkBuiltinTools(
  options?: AiSdkBuiltinToolsOptions,
): AiSdkDefaultBuiltinTools & {
  readonly toolSearch?: AiSdkBuiltinToolDefinition<
    ToolSearchToolInput,
    ToolSearchToolOutput
  >;
};
/**
 * Creates the default built-in tools, optionally including `toolSearch`.
 */
export function createAiSdkBuiltinTools(
  options?: AiSdkBuiltinToolsOptions,
): AiSdkDefaultBuiltinTools & {
  readonly toolSearch?: AiSdkBuiltinToolDefinition<
    ToolSearchToolInput,
    ToolSearchToolOutput
  >;
} {
  const toolSearchOption = options?.toolSearch;
  const tools: {
    bash: AiSdkDefaultBuiltinTools['bash'];
    readFile: AiSdkDefaultBuiltinTools['readFile'];
    writeFile: AiSdkDefaultBuiltinTools['writeFile'];
    askUserQuestions: AiSdkDefaultBuiltinTools['askUserQuestions'];
    toolSearch?: AiSdkBuiltinToolDefinition<
      ToolSearchToolInput,
      ToolSearchToolOutput
    >;
  } = {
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
  if (toolSearchOption === true) {
    tools.toolSearch = createAiSdkToolSearchTool();
  } else if (toolSearchOption != null && toolSearchOption !== false) {
    tools.toolSearch = createAiSdkToolSearchTool(toolSearchOption);
  }
  return tools;
}
