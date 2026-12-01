import type {
  HarnessV2BuiltinTool,
  HarnessV2CanonicalTool,
} from '@ai-sdk/harness';
import type { JSONSchema7 } from '@ai-sdk/provider';
import { jsonSchema } from '@ai-sdk/provider-utils';
import type {
  BashInput,
  FileEditInput,
  FileReadInput,
  FileWriteInput,
  GlobInput,
  GrepInput,
  TodoWriteInput,
} from '@anthropic-ai/claude-agent-sdk/sdk-tools';

/**
 * Output schema of the built-in tools. Claude Code reports each tool's output
 * in its own shape.
 */
const CLAUDE_CODE_BUILTIN_TOOL_OUTPUT_SCHEMA = jsonSchema<unknown>({});

/**
 * Declares one of Claude Code's built-in tools for the host. Claude Code runs
 * the tool itself; the host gates each call and records its result.
 */
function declareBuiltinTool<INPUT>(options: {
  /**
   * Description shown to the host.
   */
  description: string;

  /**
   * JSON Schema of the tool input, matching Claude Code's own input type.
   */
  inputSchema: JSONSchema7;

  /**
   * Whether the tool may run again after an interrupted execution.
   */
  replay: 'safe' | 'never';

  /**
   * Canonical declaration of the tool for cross-harness metadata, if it has a
   * canonical counterpart.
   */
  canonicalTool?: HarnessV2CanonicalTool<INPUT>;
}): HarnessV2BuiltinTool<INPUT> {
  return {
    type: 'harness-builtin',
    canonicalTool: options.canonicalTool,
    description: options.description,
    inputSchema: jsonSchema<INPUT>(options.inputSchema),
    outputSchema: CLAUDE_CODE_BUILTIN_TOOL_OUTPUT_SCHEMA,
    replay: options.replay,
  };
}

const stringProperty = (description: string): JSONSchema7 => ({
  type: 'string',
  description,
});

const numberProperty = (description: string): JSONSchema7 => ({
  type: 'number',
  description,
});

const booleanProperty = (description: string): JSONSchema7 => ({
  type: 'boolean',
  description,
});

/**
 * Claude Code's built-in tools available to a session, keyed by the names
 * Claude Code uses. The read-only tools may run again after an interrupted
 * execution, while the tools that change files or run commands never do.
 */
export const CLAUDE_CODE_BUILTIN_TOOLS = {
  Bash: declareBuiltinTool<Omit<BashInput, 'dangerouslyDisableSandbox'>>({
    description: 'Runs a shell command in the session work directory.',
    inputSchema: {
      type: 'object',
      properties: {
        command: stringProperty('The command to execute'),
        timeout: numberProperty('Optional timeout in milliseconds'),
        description: stringProperty('What the command does, in plain words'),
        run_in_background: booleanProperty(
          'Whether to run the command in the background',
        ),
      },
      required: ['command'],
    },
    replay: 'never',
    canonicalTool: { kind: 'shell', getCommand: input => input.command },
  }),
  Read: declareBuiltinTool<FileReadInput>({
    description: 'Reads a file.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: stringProperty('The absolute path to the file to read'),
        offset: numberProperty('The line number to start reading from'),
        limit: numberProperty('The number of lines to read'),
        pages: stringProperty('Page range for PDF files'),
        allow_large: booleanProperty('Whether to read a large text file'),
      },
      required: ['file_path'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'readFile', getFilePath: input => input.file_path },
  }),
  Write: declareBuiltinTool<FileWriteInput>({
    description: 'Writes a file.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: stringProperty('The absolute path to the file to write'),
        content: stringProperty('The content to write to the file'),
      },
      required: ['file_path', 'content'],
    },
    replay: 'never',
    canonicalTool: { kind: 'writeFile', getFilePath: input => input.file_path },
  }),
  Edit: declareBuiltinTool<FileEditInput>({
    description: 'Replaces text in a file.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: stringProperty('The absolute path to the file to modify'),
        old_string: stringProperty('The text to replace'),
        new_string: stringProperty('The text to replace it with'),
        replace_all: booleanProperty('Whether to replace all occurrences'),
      },
      required: ['file_path', 'old_string', 'new_string'],
    },
    replay: 'never',
    canonicalTool: { kind: 'editFile', getFilePath: input => input.file_path },
  }),
  Glob: declareBuiltinTool<GlobInput>({
    description: 'Finds files by glob pattern.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: stringProperty('The glob pattern to match files against'),
        path: stringProperty('The directory to search in'),
      },
      required: ['pattern'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'glob', getPattern: input => input.pattern },
  }),
  Grep: declareBuiltinTool<GrepInput>({
    description: 'Searches file contents with a regular expression.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: stringProperty('The regular expression to search for'),
        path: stringProperty('File or directory to search in'),
        glob: stringProperty('Glob pattern to filter files'),
        output_mode: {
          type: 'string',
          enum: ['content', 'files_with_matches', 'count'],
          description: 'What to output',
        },
        '-B': numberProperty('Lines to show before each match'),
        '-A': numberProperty('Lines to show after each match'),
        '-C': numberProperty('Lines to show around each match'),
        context: numberProperty('Lines to show around each match'),
        '-n': booleanProperty('Whether to show line numbers'),
        '-i': booleanProperty('Whether to search case insensitively'),
        '-o': booleanProperty('Whether to print only the matched parts'),
        type: stringProperty('File type to search'),
        head_limit: numberProperty('Maximum number of output entries'),
        offset: numberProperty('Number of output entries to skip'),
        multiline: booleanProperty('Whether patterns can span lines'),
      },
      required: ['pattern'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'grep', getPattern: input => input.pattern },
  }),
  TodoWrite: declareBuiltinTool<TodoWriteInput>({
    description: "Updates the session's todo list.",
    inputSchema: {
      type: 'object',
      properties: {
        todos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'completed'],
              },
              activeForm: { type: 'string' },
            },
            required: ['content', 'status', 'activeForm'],
          },
        },
      },
      required: ['todos'],
    },
    replay: 'safe',
  }),
  Skill: declareBuiltinTool<{ skill: string; args?: string }>({
    description:
      "Loads one of the session's skills, whose instructions then guide the work.",
    inputSchema: {
      type: 'object',
      properties: {
        skill: stringProperty('Name of the skill, e.g. `harness:pdf`.'),
        args: stringProperty('Arguments passed to the skill.'),
      },
      required: ['skill'],
    },
    replay: 'safe',
    canonicalTool: {
      kind: 'skill',
      getName: input => input.skill.replace(/^harness:/, ''),
    },
  }),
};

/**
 * Name of one of Claude Code's built-in tools available to a session.
 */
export type ClaudeCodeBuiltinToolName = keyof typeof CLAUDE_CODE_BUILTIN_TOOLS;

/**
 * Returns whether a name is the name of one of Claude Code's built-in tools
 * available to a session.
 */
export function isClaudeCodeBuiltinToolName(
  name: string,
): name is ClaudeCodeBuiltinToolName {
  return Object.hasOwn(CLAUDE_CODE_BUILTIN_TOOLS, name);
}
