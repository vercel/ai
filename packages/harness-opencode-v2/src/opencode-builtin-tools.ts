import {
  harnessV2QuestionsTool,
  type HarnessV2BuiltinTool,
} from '@ai-sdk/harness';
import type { JSONValue } from '@ai-sdk/provider';
import { jsonSchema } from '@ai-sdk/provider-utils';

/**
 * Input shape for OpenCode's built-in `shell` tool.
 */
export type OpenCodeShellInput = {
  /**
   * Shell command to run.
   */
  command: string;

  /**
   * Optional working directory relative to or within the workspace.
   */
  workdir?: string;

  /**
   * Optional timeout in milliseconds.
   */
  timeout?: number;
};

/**
 * Output shape for OpenCode's built-in `shell` tool.
 */
export type OpenCodeShellOutput = {
  /**
   * Process exit code, or `null` when terminated by a signal.
   */
  // oxlint-disable-next-line ai-sdk/require-optional-properties -- OpenCode shell output uses null when terminated by a signal.
  exitCode: number | null;

  /**
   * Combined command output.
   */
  output: string;

  /**
   * Elapsed wall time in seconds.
   */
  wallTimeSeconds?: number;

  /**
   * Signal name when killed by signal.
   */
  signal?: string;

  /**
   * Termination reason if killed.
   */
  killed?: string;
};

/**
 * Input shape for OpenCode's built-in `read` tool.
 */
export type OpenCodeReadInput = {
  /**
   * Path to a file, directory, or `skill://<id>/<path>` resource.
   */
  path: string;

  /**
   * 1-based line offset to start reading from.
   */
  offset?: number;

  /**
   * Maximum number of lines or entries to read.
   */
  limit?: number;
};

/**
 * Output shape for OpenCode's built-in `read` tool.
 */
export type OpenCodeReadOutput =
  | {
      /**
       * Text file payload.
       */
      type: 'text';
      /**
       * Starting 1-based line offset.
       */
      offset: number;
      /**
       * Next line offset when truncated.
       */
      next?: number;
      /**
       * File text content.
       */
      content: string;
    }
  | {
      /**
       * Directory listing payload.
       */
      type: 'directory';
      /**
       * Next entry offset when truncated.
       */
      next?: number;
      /**
       * Entry names in the directory.
       */
      entries: string[];
    }
  | {
      /**
       * Media file payload.
       */
      type: 'media';
      /**
       * MIME type of the media file.
       */
      mime: string;
      /**
       * Optional filename.
       */
      name?: string;
      /**
       * Data URI or resource URI.
       */
      uri: string;
    };

/**
 * Input shape for OpenCode's built-in `write` tool.
 */
export type OpenCodeWriteInput = {
  /**
   * Path to the file to write.
   */
  path: string;

  /**
   * Complete file content.
   */
  content: string;
};

/**
 * Input shape for OpenCode's built-in `edit` tool.
 */
export type OpenCodeEditInput = {
  /**
   * Path to the file to edit.
   */
  path: string;

  /**
   * Text to replace.
   */
  oldString: string;

  /**
   * Replacement text.
   */
  newString: string;

  /**
   * Whether to replace every occurrence.
   */
  replaceAll?: boolean;
};

/**
 * Input shape for OpenCode's built-in `patch` tool.
 */
export type OpenCodePatchInput = {
  /**
   * Patch text in OpenCode's patch format.
   */
  patchText: string;
};

/**
 * Input shape for OpenCode's built-in `glob` tool.
 */
export type OpenCodeGlobInput = {
  /**
   * Glob pattern to match.
   */
  pattern: string;

  /**
   * Optional relative directory path to search within.
   */
  path?: string;

  /**
   * Whether to include hidden files.
   */
  hidden?: boolean;

  /**
   * Maximum number of entries to return.
   */
  limit?: number;
};

/**
 * Input shape for OpenCode's built-in `grep` tool.
 */
export type OpenCodeGrepInput = {
  /**
   * Search pattern.
   */
  pattern: string;

  /**
   * Optional relative directory path to search within.
   */
  path?: string;

  /**
   * Optional file glob include filter.
   */
  include?: string;

  /**
   * Whether to treat `pattern` as a literal string.
   */
  literal?: boolean;

  /**
   * Whether search is case-sensitive.
   */
  caseSensitive?: boolean;

  /**
   * Maximum number of matches to return.
   */
  limit?: number;
};

/**
 * Input shape for OpenCode's built-in `skill` tool.
 */
export type OpenCodeSkillInput = {
  /**
   * Skill identifier to load.
   */
  id: string;
};

/**
 * Output shape for OpenCode's built-in `skill` tool.
 */
export type OpenCodeSkillOutput = {
  /**
   * Base directory or `skill://` URI of the loaded skill.
   */
  directory: string;

  /**
   * Rendered skill instructions content.
   */
  content: string;
};

/**
 * Built-in OpenCode tool names exposed by `@ai-sdk/harness-opencode-v2`.
 */
export const OPENCODE_BUILTIN_TOOL_NAMES = [
  'shell',
  'read',
  'write',
  'edit',
  'patch',
  'glob',
  'grep',
  'skill',
  'askUserQuestions',
] as const;

/**
 * Union of OpenCode built-in tool names exposed by this adapter.
 */
export type OpenCodeBuiltinToolName =
  (typeof OPENCODE_BUILTIN_TOOL_NAMES)[number];

/**
 * OpenCode built-in tools whose execution is read-only and safe to replay.
 */
export const OPENCODE_READ_ONLY_BUILTIN_TOOLS = new Set<string>([
  'read',
  'glob',
  'grep',
  'skill',
]);

/**
 * Permission action OpenCode requests for each exposed built-in tool.
 */
export const OPENCODE_PERMISSION_OF: Record<OpenCodeBuiltinToolName, string> = {
  shell: 'shell',
  read: 'read',
  write: 'edit',
  edit: 'edit',
  patch: 'edit',
  glob: 'glob',
  grep: 'grep',
  skill: 'skill',
  askUserQuestions: 'question',
};

const JSON_VALUE_OUTPUT_SCHEMA = jsonSchema<JSONValue>({});

/**
 * OpenCode `patch` header kinds that name a target file path.
 */
const OPENCODE_PATCH_HEADER_KINDS = [
  'Add File',
  'Update File',
  'Delete File',
  'Move to',
] as const;

/**
 * Header kind of an OpenCode `patch` line that names a target file path.
 */
type OpenCodePatchHeaderKind = (typeof OPENCODE_PATCH_HEADER_KINDS)[number];

/**
 * Reads the target file path of one OpenCode `patch` line, if it is a file
 * header.
 *
 * Mirrors OpenCode's patch parser (`Patch.parse` in `@opencode/util`): lines are
 * split on `\n` with one trailing `\r` removed, and the header is matched on the
 * trimmed line. A CRLF patch, or a header indented by the model, must name the
 * same file for authorization as it does for execution.
 */
function readOpenCodePatchHeader(
  line: string,
):
  | { readonly kind: OpenCodePatchHeaderKind; readonly filePath: string }
  | undefined {
  const header = (line.endsWith('\r') ? line.slice(0, -1) : line).trim();
  for (const kind of OPENCODE_PATCH_HEADER_KINDS) {
    const prefix = `*** ${kind}: `;
    if (header.startsWith(prefix)) {
      const filePath = header.slice(prefix.length).trim();
      if (filePath.length > 0) {
        return { kind, filePath };
      }
    }
  }
  return undefined;
}

/**
 * Extracts every target file path referenced in an OpenCode `patch` header.
 */
function extractOpenCodePatchFilePaths(
  patchText: string,
): readonly string[] | undefined {
  if (typeof patchText !== 'string' || patchText.length === 0) {
    return undefined;
  }
  const paths: string[] = [];
  for (const line of patchText.split('\n')) {
    const header = readOpenCodePatchHeader(line);
    if (header != null) {
      paths.push(header.filePath);
    }
  }
  return paths.length > 0 ? paths : undefined;
}

/**
 * Rewrites the target file paths of an OpenCode `patch` with `mapPath`, leaving
 * every other line untouched.
 *
 * The engine evaluates `fileEdits` rules against the paths that
 * `extractOpenCodePatchFilePaths()` reads back from the patch, while the sandbox
 * maps OpenCode's virtual workspace directory onto the session work directory
 * when the patch runs. Rewriting the headers with the same translation keeps
 * authorization and execution on one file.
 */
export function mapOpenCodePatchFilePaths(options: {
  /**
   * Patch text in OpenCode's patch format.
   */
  patchText: string;

  /**
   * Maps one header file path to the path used for policy evaluation.
   */
  mapPath: (filePath: string) => string;
}): string {
  const { patchText, mapPath } = options;
  if (typeof patchText !== 'string' || patchText.length === 0) {
    return patchText;
  }
  let changed = false;
  const mapped = patchText
    .split('\n')
    .map(line => {
      const header = readOpenCodePatchHeader(line);
      if (header == null) {
        return line;
      }
      const mappedPath = mapPath(header.filePath);
      if (mappedPath === header.filePath) {
        return line;
      }
      changed = true;
      const indentation = line.slice(0, line.length - line.trimStart().length);
      const carriageReturn = line.endsWith('\r') ? '\r' : '';
      return `${indentation}*** ${header.kind}: ${mappedPath}${carriageReturn}`;
    })
    .join('\n');
  return changed ? mapped : patchText;
}

/**
 * Built-in tools declared by `@ai-sdk/harness-opencode-v2`.
 */
export const OPENCODE_BUILTIN_TOOLS = {
  shell: {
    type: 'harness-builtin',
    description: 'Run a shell command in the session sandbox.',
    inputSchema: jsonSchema<OpenCodeShellInput>({
      type: 'object',
      properties: {
        command: { type: 'string' },
        workdir: { type: 'string' },
        timeout: { type: 'integer', minimum: 0 },
      },
      required: ['command'],
      additionalProperties: false,
    }),
    outputSchema: jsonSchema<OpenCodeShellOutput>({
      type: 'object',
      properties: {
        exitCode: { type: ['integer', 'null'] },
        output: { type: 'string' },
        wallTimeSeconds: { type: 'number' },
        signal: { type: 'string' },
        killed: { type: 'string' },
      },
      required: ['exitCode', 'output'],
    }),
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => input.command,
      getCwd: input => input.workdir,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeShellInput, OpenCodeShellOutput>,
  read: {
    type: 'harness-builtin',
    description: 'Read a file, directory, or skill resource from the sandbox.',
    inputSchema: jsonSchema<OpenCodeReadInput>({
      type: 'object',
      properties: {
        path: { type: 'string' },
        offset: { type: 'integer' },
        limit: { type: 'integer', minimum: 0 },
      },
      required: ['path'],
      additionalProperties: false,
    }),
    outputSchema: jsonSchema<OpenCodeReadOutput>({
      type: 'object',
    }),
    replay: 'safe',
    canonicalTool: {
      kind: 'readFile',
      getFilePath: input =>
        typeof input.path === 'string' && input.path.startsWith('skill://')
          ? undefined
          : input.path,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeReadInput, OpenCodeReadOutput>,
  write: {
    type: 'harness-builtin',
    description: 'Write a file in the session sandbox.',
    inputSchema: jsonSchema<OpenCodeWriteInput>({
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    }),
    outputSchema: jsonSchema<string>({ type: 'string' }),
    replay: 'never',
    canonicalTool: {
      kind: 'writeFile',
      getFilePath: input => input.path,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeWriteInput, string>,
  edit: {
    type: 'harness-builtin',
    description: 'Edit an existing file in the session sandbox.',
    inputSchema: jsonSchema<OpenCodeEditInput>({
      type: 'object',
      properties: {
        path: { type: 'string' },
        oldString: { type: 'string' },
        newString: { type: 'string' },
        replaceAll: { type: 'boolean' },
      },
      required: ['path', 'oldString', 'newString'],
      additionalProperties: false,
    }),
    outputSchema: jsonSchema<string>({ type: 'string' }),
    replay: 'never',
    canonicalTool: {
      kind: 'editFile',
      getFilePath: input => input.path,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeEditInput, string>,
  patch: {
    type: 'harness-builtin',
    description: 'Apply a multi-file patch in the session sandbox.',
    inputSchema: jsonSchema<OpenCodePatchInput>({
      type: 'object',
      properties: {
        patchText: { type: 'string' },
      },
      required: ['patchText'],
      additionalProperties: false,
    }),
    outputSchema: JSON_VALUE_OUTPUT_SCHEMA,
    replay: 'never',
    canonicalTool: {
      kind: 'patchFiles',
      getFilePaths: input => extractOpenCodePatchFilePaths(input.patchText),
    },
  } satisfies HarnessV2BuiltinTool<OpenCodePatchInput, JSONValue>,
  glob: {
    type: 'harness-builtin',
    description: 'Find files matching a glob pattern in the session sandbox.',
    inputSchema: jsonSchema<OpenCodeGlobInput>({
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: { type: 'string' },
        hidden: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1 },
      },
      required: ['pattern'],
      additionalProperties: false,
    }),
    outputSchema: JSON_VALUE_OUTPUT_SCHEMA,
    replay: 'safe',
    canonicalTool: {
      kind: 'glob',
      getPattern: input => input.pattern,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeGlobInput, JSONValue>,
  grep: {
    type: 'harness-builtin',
    description: 'Search file contents in the session sandbox.',
    inputSchema: jsonSchema<OpenCodeGrepInput>({
      type: 'object',
      properties: {
        pattern: { type: 'string', minLength: 1 },
        path: { type: 'string' },
        include: { type: 'string' },
        literal: { type: 'boolean' },
        caseSensitive: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1 },
      },
      required: ['pattern'],
      additionalProperties: false,
    }),
    outputSchema: JSON_VALUE_OUTPUT_SCHEMA,
    replay: 'safe',
    canonicalTool: {
      kind: 'grep',
      getPattern: input => input.pattern,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeGrepInput, JSONValue>,
  skill: {
    type: 'harness-builtin',
    description: 'Load a skill by ID.',
    inputSchema: jsonSchema<OpenCodeSkillInput>({
      type: 'object',
      properties: {
        id: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    }),
    outputSchema: jsonSchema<OpenCodeSkillOutput>({
      type: 'object',
      properties: {
        directory: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['directory', 'content'],
    }),
    replay: 'safe',
    canonicalTool: {
      kind: 'skill',
      getName: input => input.id,
    },
  } satisfies HarnessV2BuiltinTool<OpenCodeSkillInput, OpenCodeSkillOutput>,
  askUserQuestions: harnessV2QuestionsTool,
} as const;
