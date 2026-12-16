import { jsonSchema } from '@ai-sdk/provider-utils';
import type { AiSdkBuiltinToolDefinition } from '../ai-sdk-harness';
import { assertSupportedFilePath } from './file-path';

const DEFAULT_LINE_COUNT = 400;
const MAX_LINE_COUNT = 2000;
const MAX_LINE_LENGTH = 2000;

/**
 * Input of a `readFile` built-in tool call.
 */
export type ReadFileToolInput = {
  /**
   * File path relative to the workspace, or an absolute path in the sandbox.
   */
  readonly path: string;

  /**
   * 1-based first line to return. Defaults to 1.
   */
  readonly startLine?: number;

  /**
   * Maximum number of lines to return. Defaults to 400.
   */
  readonly lineCount?: number;
};

/**
 * Output of a `readFile` built-in tool call.
 */
export type ReadFileToolOutput = {
  /**
   * Path of the file read.
   */
  readonly path: string;

  /**
   * Numbered lines of the requested file slice.
   */
  readonly content: string;

  /**
   * Total number of lines in the file.
   */
  readonly totalLines: number;

  /**
   * 1-based first line returned.
   */
  readonly startLine: number;

  /**
   * 1-based last line returned.
   */
  readonly endLine: number;

  /**
   * Whether additional lines exist beyond `endLine`.
   */
  readonly truncated: boolean;
};

const READ_FILE_INPUT_SCHEMA = jsonSchema<ReadFileToolInput>({
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: 'Relative to the workspace, or absolute.',
    },
    startLine: {
      type: 'integer',
      minimum: 1,
      description: '1-based first line to return.',
    },
    lineCount: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_LINE_COUNT,
      description: `Number of lines to return. Defaults to ${DEFAULT_LINE_COUNT} (maximum ${MAX_LINE_COUNT}).`,
    },
  },
  required: ['path'],
  additionalProperties: false,
});

const READ_FILE_OUTPUT_SCHEMA = jsonSchema<ReadFileToolOutput>({
  type: 'object',
  properties: {
    path: { type: 'string' },
    content: { type: 'string' },
    totalLines: { type: 'number' },
    startLine: { type: 'number' },
    endLine: { type: 'number' },
    truncated: { type: 'boolean' },
  },
  required: [
    'path',
    'content',
    'totalLines',
    'startLine',
    'endLine',
    'truncated',
  ],
  additionalProperties: false,
});

/**
 * Creates the built-in `readFile` tool backed by `experimental_sandboxWorkspace`.
 */
export function createAiSdkReadFileTool(): AiSdkBuiltinToolDefinition<
  ReadFileToolInput,
  ReadFileToolOutput
> {
  return {
    type: 'function',
    description:
      'Read a text file from the sandbox as numbered lines. ' +
      'Accepts a path relative to the workspace or an absolute path. ' +
      'Home-relative paths starting with `~` are not supported. ' +
      'For part of a large file, pass startLine (1-based) and lineCount.',
    inputSchema: READ_FILE_INPUT_SCHEMA,
    outputSchema: READ_FILE_OUTPUT_SCHEMA,
    replay: 'safe',
    canonicalTool: {
      kind: 'readFile',
      getFilePath: input => input.path,
    },
    execute: async (
      { path, startLine = 1, lineCount = DEFAULT_LINE_COUNT },
      { abortSignal, experimental_sandboxWorkspace: workspace },
    ) => {
      assertSupportedFilePath({ toolName: 'readFile', path });

      if (workspace == null) {
        throw new Error(
          'Cannot run readFile tool without an experimental_sandboxWorkspace.',
        );
      }

      const rawText = await workspace.readTextFile({
        path,
        abortSignal,
      });
      if (rawText == null) {
        throw new Error(`File not found: ${path}`);
      }

      const allLines = rawText.split(/\r?\n/);
      const totalLines = allLines.length;
      const safeStart = Math.max(1, Math.floor(startLine));
      const safeCount = Math.min(
        MAX_LINE_COUNT,
        Math.max(1, Math.floor(lineCount)),
      );
      const slice = allLines.slice(safeStart - 1, safeStart - 1 + safeCount);
      const endLine =
        slice.length === 0 ? safeStart - 1 : safeStart + slice.length - 1;
      const truncated = endLine < totalLines;

      const numbered = slice
        .map((line, index) => {
          const lineNumber = safeStart + index;
          const displayLine =
            line.length > MAX_LINE_LENGTH
              ? `${line.slice(0, MAX_LINE_LENGTH)}... [truncated]`
              : line;
          return `${lineNumber}\t${displayLine}`;
        })
        .join('\n');

      return {
        path,
        content: numbered,
        totalLines,
        startLine: safeStart,
        endLine,
        truncated,
      };
    },
  };
}
