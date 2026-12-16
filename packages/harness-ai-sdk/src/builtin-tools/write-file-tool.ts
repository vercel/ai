import { jsonSchema } from '@ai-sdk/provider-utils';
import type { AiSdkBuiltinToolDefinition } from '../ai-sdk-harness';
import { assertSupportedFilePath } from './file-path';

/**
 * Input of a `writeFile` built-in tool call.
 */
export type WriteFileToolInput = {
  /**
   * File path relative to the workspace, or an absolute path in the sandbox.
   */
  readonly path: string;

  /**
   * Complete UTF-8 text content to write to the file.
   */
  readonly content: string;
};

/**
 * Output of a `writeFile` built-in tool call.
 */
export type WriteFileToolOutput = {
  /**
   * Path of the written file.
   */
  readonly path: string;

  /**
   * Number of UTF-8 bytes written.
   */
  readonly bytesWritten: number;
};

const WRITE_FILE_INPUT_SCHEMA = jsonSchema<WriteFileToolInput>({
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: 'Relative to the workspace, or absolute.',
    },
    content: {
      type: 'string',
      description: 'Complete content to write to the file.',
    },
  },
  required: ['path', 'content'],
  additionalProperties: false,
});

const WRITE_FILE_OUTPUT_SCHEMA = jsonSchema<WriteFileToolOutput>({
  type: 'object',
  properties: {
    path: { type: 'string' },
    bytesWritten: { type: 'number' },
  },
  required: ['path', 'bytesWritten'],
  additionalProperties: false,
});

/**
 * Creates the built-in `writeFile` tool backed by `experimental_sandboxWorkspace`.
 */
export function createAiSdkWriteFileTool(): AiSdkBuiltinToolDefinition<
  WriteFileToolInput,
  WriteFileToolOutput
> {
  return {
    type: 'function',
    description:
      'Create a file, or overwrite an existing one, with the complete content given. ' +
      'Accepts a path relative to the workspace or an absolute path and creates parent directories as needed. ' +
      'Home-relative paths starting with `~` are not supported.',
    inputSchema: WRITE_FILE_INPUT_SCHEMA,
    outputSchema: WRITE_FILE_OUTPUT_SCHEMA,
    replay: 'never',
    canonicalTool: {
      kind: 'writeFile',
      getFilePath: input => input.path,
    },
    execute: async (
      { path, content },
      { abortSignal, experimental_sandboxWorkspace: workspace },
    ) => {
      assertSupportedFilePath({ toolName: 'writeFile', path });

      if (workspace == null) {
        throw new Error(
          'Cannot run writeFile tool without an experimental_sandboxWorkspace.',
        );
      }

      await workspace.writeFiles({
        files: [{ path, content }],
        abortSignal,
      });

      return {
        path,
        bytesWritten: new TextEncoder().encode(content).byteLength,
      };
    },
  };
}
