import {
  harnessV2BuiltinTool,
  HARNESS_V2_QUESTIONS_TOOL,
  type HarnessV2BuiltinTool,
  type HarnessV2CanonicalTool,
  type HarnessV2ScopedSandboxSession,
} from '@ai-sdk/harness';
import type { JSONSchema7, JSONValue } from '@ai-sdk/provider';
import { isRecord, jsonSchema } from '@ai-sdk/provider-utils';
import type { AgentTool, AgentToolParams } from '@earendil-works/pi-agent-core';
import type { ImageContent, TextContent } from '@earendil-works/pi-ai';
import {
  createBashToolDefinition,
  createEditTool,
  createEditToolDefinition,
  createFindTool,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsTool,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteTool,
  createWriteToolDefinition,
  type BashToolInput,
  type EditOperations,
  type EditToolInput,
  type FindOperations,
  type FindToolInput,
  type GrepToolInput,
  type LsOperations,
  type LsToolInput,
  type ReadToolInput,
  type WriteOperations,
  type WriteToolInput,
} from '@earendil-works/pi-coding-agent';
import { posix } from 'node:path';
import { createPiBashTool } from './pi-bash-tool';
import { createPiGrepTool } from './pi-grep-tool';
import { createPiReadTool } from './pi-read-tool';
import {
  createPiSandboxOperations,
  expandSandboxHome,
} from './pi-sandbox-operations';
import { toJSONObject } from './to-json-value';
import {
  PI_TOOL_SEARCH_TOOL_NAME,
  type PiToolSearchInput,
  type PiToolSearchOutput,
} from './pi-tool-search';

/**
 * Parameter schemas of Pi's built-in tools, keyed by tool name.
 */
type PiBuiltinToolSchemas = {
  /**
   * Parameter schema of the read tool.
   */
  read: ReturnType<typeof createReadToolDefinition>['parameters'];

  /**
   * Parameter schema of the write tool.
   */
  write: ReturnType<typeof createWriteToolDefinition>['parameters'];

  /**
   * Parameter schema of the edit tool.
   */
  edit: ReturnType<typeof createEditToolDefinition>['parameters'];

  /**
   * Parameter schema of the bash tool.
   */
  bash: ReturnType<typeof createBashToolDefinition>['parameters'];

  /**
   * Parameter schema of the grep tool.
   */
  grep: ReturnType<typeof createGrepToolDefinition>['parameters'];

  /**
   * Parameter schema of the find tool.
   */
  find: ReturnType<typeof createFindToolDefinition>['parameters'];

  /**
   * Parameter schema of the ls tool.
   */
  ls: ReturnType<typeof createLsToolDefinition>['parameters'];
};

/**
 * Name of one of Pi's built-in tools.
 */
export type PiBuiltinToolName = keyof PiBuiltinToolSchemas;

/**
 * Pi tool of the built-in tool `NAME`, with the tool's parameter schema and
 * typed input.
 */
export type PiBuiltinAgentTool<
  NAME extends PiBuiltinToolName = PiBuiltinToolName,
> = AgentTool<PiBuiltinToolSchemas[NAME], unknown>;

/**
 * Input of a call of the built-in tool `NAME`.
 */
export type PiBuiltinToolInput<NAME extends PiBuiltinToolName> =
  AgentToolParams<PiBuiltinToolSchemas[NAME]>;

/**
 * Pi's definition of the built-in tool `NAME`: everything of its Pi tool
 * except the execution.
 */
export type PiBuiltinToolDefinition<NAME extends PiBuiltinToolName> = Omit<
  PiBuiltinAgentTool<NAME>,
  'execute'
> & {
  /**
   * One-line tool description included in Pi's base system prompt.
   */
  readonly promptSnippet?: string;

  /**
   * Tool-specific guideline bullets included in Pi's base system prompt.
   */
  readonly promptGuidelines?: readonly string[];
};

/**
 * Pi's definitions of its built-in tools. None of their names, descriptions
 * or parameter schemas depend on the working directory passed here; the
 * tools that run are created by `createPiBuiltinToolExecutors()` with the
 * sandbox working directory.
 */
export const PI_BUILTIN_TOOL_DEFINITIONS: {
  [NAME in PiBuiltinToolName]: PiBuiltinToolDefinition<NAME>;
} = {
  read: createReadToolDefinition('/'),
  write: createWriteToolDefinition('/'),
  edit: createEditToolDefinition('/'),
  bash: createBashToolDefinition('/'),
  grep: createGrepToolDefinition('/'),
  find: createFindToolDefinition('/'),
  ls: createLsToolDefinition('/'),
};

/**
 * Output of a built-in tool call: the content Pi shows the model, the
 * tool's details, and whether the result is an error.
 */
export type PiBuiltinToolOutput = {
  /**
   * Text and image content shown to the model.
   */
  content: Array<TextContent | ImageContent>;

  /**
   * Structured details reported by the tool, e.g. truncation information.
   */
  details?: JSONValue;

  /**
   * Whether the result is an error result.
   */
  isError?: boolean;
};

/**
 * JSON Schema of `PiBuiltinToolOutput`.
 */
const PI_BUILTIN_TOOL_OUTPUT_SCHEMA = jsonSchema<PiBuiltinToolOutput>({
  type: 'object',
  properties: {
    content: { type: 'array' },
    details: {},
    isError: { type: 'boolean' },
  },
  required: ['content'],
});

/**
 * Converts a parameter schema of a Pi tool into a plain JSON Schema, without
 * the TypeBox metadata Pi's schemas carry.
 */
function toJSONSchema(options: {
  /**
   * Parameter schema of the tool.
   */
  schema: object;
}): JSONSchema7 {
  const schema = toJSONObject({ value: options.schema });
  if (!isRecord(schema)) {
    throw new Error('The tool parameter schema is not a JSON Schema object.');
  }
  return schema;
}

/**
 * Declares one of Pi's built-in tools with Pi's description and parameter
 * schema and the tool's replay policy.
 */
function declareBuiltinTool<INPUT>(options: {
  /**
   * Pi's definition of the tool.
   */
  definition: PiBuiltinToolDefinition<PiBuiltinToolName>;

  /**
   * Whether the tool may run again after an interrupted execution.
   */
  replay: 'safe' | 'never';

  /**
   * Canonical tool declaration for cross-harness metadata.
   */
  canonicalTool: HarnessV2CanonicalTool<INPUT>;
}): HarnessV2BuiltinTool<INPUT, PiBuiltinToolOutput> {
  return harnessV2BuiltinTool({
    description: options.definition.description,
    inputSchema: jsonSchema<INPUT>(
      toJSONSchema({ schema: options.definition.parameters }),
    ),
    outputSchema: PI_BUILTIN_TOOL_OUTPUT_SCHEMA,
    replay: options.replay,
    canonicalTool: options.canonicalTool,
  });
}

/**
 * Pi's built-in tools as exposed to the host: the read-only tools may run
 * again after an interrupted execution, while the tools that change files or
 * run commands never do.
 */
export const PI_BUILTIN_TOOLS = {
  read: declareBuiltinTool<ReadToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.read,
    replay: 'safe',
    canonicalTool: {
      kind: 'readFile',
      getFilePath: input => input.path,
    },
  }),
  write: declareBuiltinTool<WriteToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.write,
    replay: 'never',
    canonicalTool: {
      kind: 'writeFile',
      getFilePath: input => input.path,
    },
  }),
  edit: declareBuiltinTool<EditToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.edit,
    replay: 'never',
    canonicalTool: {
      kind: 'editFile',
      getFilePath: input => input.path,
    },
  }),
  bash: declareBuiltinTool<BashToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.bash,
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => input.command,
    },
  }),
  grep: declareBuiltinTool<GrepToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.grep,
    replay: 'safe',
    canonicalTool: {
      kind: 'grep',
      getPattern: input => input.pattern,
    },
  }),
  find: declareBuiltinTool<FindToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.find,
    replay: 'safe',
    canonicalTool: {
      kind: 'glob',
      getPattern: input => input.pattern,
    },
  }),
  ls: declareBuiltinTool<LsToolInput>({
    definition: PI_BUILTIN_TOOL_DEFINITIONS.ls,
    replay: 'safe',
    canonicalTool: {
      kind: 'listDirectory',
      getDirPath: input => input.path ?? '',
    },
  }),
  [PI_TOOL_SEARCH_TOOL_NAME]: harnessV2BuiltinTool({
    description:
      'Search deferred tools by name, server, or description and load matching tools so they can be called on the next step.',
    inputSchema: jsonSchema<PiToolSearchInput>({
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query or tool name keywords.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Maximum number of matching tools to load (default: 8).',
        },
      },
      required: ['query'],
      additionalProperties: false,
    }),
    outputSchema: jsonSchema<PiToolSearchOutput>({
      type: 'object',
      properties: {
        loaded: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
            },
            required: ['name', 'description'],
            additionalProperties: false,
          },
        },
      },
      required: ['loaded'],
      additionalProperties: false,
    }),
    replay: 'safe',
  }),
  askUserQuestions: HARNESS_V2_QUESTIONS_TOOL,
};

/**
 * Returns whether a name is the name of one of Pi's built-in tools.
 */
export function isPiBuiltinToolName(name: string): name is PiBuiltinToolName {
  return Object.hasOwn(PI_BUILTIN_TOOL_DEFINITIONS, name);
}

/**
 * Sandbox a built-in tool runs on.
 */
export type PiToolSandbox = {
  /**
   * Scoped sandbox session the tool acts on.
   */
  session: HarnessV2ScopedSandboxSession;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Home directory of the sandbox user, which a leading `~` refers to.
   */
  home: string;
};

/**
 * Pi's built-in tools operating on a sandbox, keyed by tool name.
 */
export type PiBuiltinToolExecutors = {
  [NAME in PiBuiltinToolName]: PiBuiltinAgentTool<NAME>;
};

/**
 * Returns a tool input whose `path`, if it is a string, is resolved to an
 * absolute POSIX path against the sandbox working directory and home directory.
 *
 * Passing an absolute path into Pi's built-in tools ensures Pi's `resolveToCwd`
 * and `normalizePath` cannot perform a secondary `@` strip, `file://` decode,
 * or host `os.homedir()` tilde expansion after policy evaluation.
 */
function resolveInputPath<INPUT>(options: {
  /**
   * Tool input.
   */
  input: INPUT;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Home directory of the sandbox user.
   */
  home: string;
}): INPUT {
  const { input, workDir, home } = options;
  if (
    typeof input !== 'object' ||
    input === null ||
    !('path' in input) ||
    typeof input.path !== 'string'
  ) {
    return input;
  }
  const expanded = expandSandboxHome({ path: input.path, home });
  return { ...input, path: posix.resolve(workDir, expanded) };
}

/**
 * Wraps a tool so that its `path` input is resolved to an absolute POSIX path
 * against the sandbox working directory and home directory before execution.
 * Pi's tools would otherwise re-normalize leading `@`, `file://`, and `~`
 * (expanding `~` against the host machine's home directory).
 */
function withSandboxPath<PARAMETERS extends object, DETAILS>(options: {
  /**
   * Tool to wrap.
   */
  tool: AgentTool<PARAMETERS, DETAILS>;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Home directory of the sandbox user.
   */
  home: string;
}): AgentTool<PARAMETERS, DETAILS> {
  const { tool, workDir, home } = options;
  return {
    ...tool,
    execute: (toolCallId, input, signal, onUpdate) =>
      tool.execute(
        toolCallId,
        resolveInputPath({ input, workDir, home }),
        signal,
        onUpdate,
      ),
  };
}

/**
 * Wraps `EditOperations` / `WriteOperations` so every filesystem operation is
 * pinned to a single policy-approved absolute path (and its parent directory
 * for `mkdir`).
 *
 * Pi's `edit` and `write` tools run internal path normalization and alternate
 * spelling lookups (such as Unicode space normalization or typographic
 * apostrophe / NFD candidates) after policy evaluation. Rejecting any path
 * other than `approvedPath` ensures Pi cannot redirect I/O to a different
 * file or symlink than the one approved by `builtinToolApprovalPolicy`.
 */
function createPinnedFileOperations(options: {
  /**
   * Underlying sandbox operations.
   */
  operations: EditOperations & WriteOperations;

  /**
   * Exact absolute POSIX path approved by policy.
   */
  approvedPath: string;
}): EditOperations & WriteOperations {
  const { operations, approvedPath } = options;
  const approvedDir = posix.dirname(approvedPath);
  const assertApprovedPath = (filePath: string): void => {
    if (filePath !== approvedPath) {
      throw new Error(
        `Refused to access '${filePath}': path differs from approved path '${approvedPath}'.`,
      );
    }
  };
  return {
    async access(filePath) {
      if (filePath !== approvedPath) {
        const error = new Error(
          `ENOENT: no such file or directory, access '${filePath}'`,
        ) as NodeJS.ErrnoException;
        error.code = 'ENOENT';
        throw error;
      }
      await operations.access(filePath);
    },
    async readFile(filePath) {
      assertApprovedPath(filePath);
      return operations.readFile(filePath);
    },
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- Pi `WriteOperations` signature.
    async writeFile(filePath, content) {
      assertApprovedPath(filePath);
      await operations.writeFile(filePath, content);
    },
    async mkdir(directory) {
      if (directory !== approvedDir) {
        throw new Error(
          `Refused to create directory '${directory}': outside approved path '${approvedPath}'.`,
        );
      }
      await operations.mkdir(directory);
    },
  };
}

/**
 * Wraps a Pi file-mutation tool (`write` or `edit`) so each call resolves
 * `input.path` to an absolute sandbox POSIX path and runs against operations
 * pinned strictly to that resolved path.
 */
function withPinnedSandboxPath<PARAMETERS extends object, DETAILS>(options: {
  /**
   * Creates a Pi tool instance backed by the supplied operations.
   */
  createTool: (
    operations: EditOperations & WriteOperations,
  ) => AgentTool<PARAMETERS, DETAILS>;

  /**
   * Shared sandbox operations.
   */
  operations: EditOperations & WriteOperations;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Home directory of the sandbox user.
   */
  home: string;
}): AgentTool<PARAMETERS, DETAILS> {
  const { createTool, operations, workDir, home } = options;
  const baseTool = createTool(operations);
  return {
    ...baseTool,
    execute: (toolCallId, input, signal, onUpdate) => {
      const resolvedInput = resolveInputPath({ input, workDir, home });
      const approvedPath =
        typeof resolvedInput === 'object' &&
        resolvedInput !== null &&
        'path' in resolvedInput &&
        typeof resolvedInput.path === 'string'
          ? resolvedInput.path
          : undefined;
      if (approvedPath == null) {
        throw new Error('Pi file tool input must include a string `path`.');
      }
      const pinnedOperations = createPinnedFileOperations({
        operations,
        approvedPath,
      });
      return createTool(pinnedOperations).execute(
        toolCallId,
        resolvedInput,
        signal,
        onUpdate,
      );
    },
  };
}

/**
 * Wraps `FindOperations` / `LsOperations` so directory lookup and enumeration
 * are pinned to a single policy-approved absolute path (and its direct entries
 * for `stat`).
 *
 * Pi's `find` and `ls` tools probe alternate filename spellings (such as
 * Unicode space normalization or typographic apostrophe / NFD candidates)
 * through `exists()` after policy evaluation. Rejecting any path other than
 * `approvedPath` prevents redirecting directory reads to a different path.
 */
function createPinnedDirectoryOperations(options: {
  /**
   * Underlying sandbox operations.
   */
  operations: FindOperations & LsOperations;

  /**
   * Exact absolute POSIX directory path approved by policy.
   */
  approvedPath: string;
}): FindOperations & LsOperations {
  const { operations, approvedPath } = options;
  const assertApprovedDir = (directory: string): void => {
    if (directory !== approvedPath) {
      throw new Error(
        `Refused to access '${directory}': path differs from approved path '${approvedPath}'.`,
      );
    }
  };
  return {
    async exists(filePath) {
      if (filePath !== approvedPath) {
        return false;
      }
      return operations.exists(filePath);
    },
    async stat(filePath) {
      if (
        filePath !== approvedPath &&
        posix.dirname(filePath) !== approvedPath
      ) {
        throw new Error(
          `Refused to access '${filePath}': outside approved path '${approvedPath}'.`,
        );
      }
      return operations.stat(filePath);
    },
    async readdir(directory) {
      assertApprovedDir(directory);
      return operations.readdir(directory);
    },
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- Pi `FindOperations` signature.
    async glob(pattern, directory, globOptions) {
      assertApprovedDir(directory);
      return operations.glob(pattern, directory, globOptions);
    },
  };
}

/**
 * Wraps a Pi directory-reading tool (`find` or `ls`) so each call resolves
 * `input.path` (defaulting to `workDir`) to an absolute sandbox POSIX path and
 * runs against operations pinned strictly to that resolved path.
 */
function withPinnedSandboxDirectoryPath<
  PARAMETERS extends object,
  DETAILS,
>(options: {
  /**
   * Creates a Pi tool instance backed by the supplied operations.
   */
  createTool: (
    operations: FindOperations & LsOperations,
  ) => AgentTool<PARAMETERS, DETAILS>;

  /**
   * Shared sandbox operations.
   */
  operations: FindOperations & LsOperations;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Home directory of the sandbox user.
   */
  home: string;
}): AgentTool<PARAMETERS, DETAILS> {
  const { createTool, operations, workDir, home } = options;
  const baseTool = createTool(operations);
  return {
    ...baseTool,
    execute: (toolCallId, input, signal, onUpdate) => {
      const resolvedInput = resolveInputPath({ input, workDir, home });
      const approvedPath =
        typeof resolvedInput === 'object' &&
        resolvedInput !== null &&
        'path' in resolvedInput &&
        typeof resolvedInput.path === 'string'
          ? resolvedInput.path
          : posix.resolve(workDir);
      const pinnedOperations = createPinnedDirectoryOperations({
        operations,
        approvedPath,
      });
      return createTool(pinnedOperations).execute(
        toolCallId,
        resolvedInput,
        signal,
        onUpdate,
      );
    },
  };
}

/**
 * Creates Pi's built-in tools operating on a sandbox.
 *
 * The write, edit, find and ls tools are Pi's own implementations, operating
 * on the sandbox through `createPiSandboxOperations()`. Write, edit, find, and
 * ls pin their per-call operations to the exact resolved input path so Pi's
 * internal Unicode normalization and alternate-spelling lookups cannot
 * redirect I/O away from the policy-approved path. Pi's read tool probes the
 * local filesystem for filename variants via `resolveReadPathAsync()`, and
 * Pi's grep and bash tools run ripgrep and a shell on the local machine, so
 * their sandbox counterparts from `createPiReadTool()`, `createPiGrepTool()`
 * and `createPiBashTool()` are used instead. A leading `~` in the `path` input
 * refers to the sandbox user's home directory, and all `path` inputs are
 * resolved to absolute sandbox POSIX paths before Pi's tools run. Failures are
 * thrown, like Pi's tools throw them.
 */
export function createPiBuiltinToolExecutors(options: {
  /**
   * Sandbox the tools run on.
   */
  sandbox: PiToolSandbox;
}): PiBuiltinToolExecutors {
  const { session, workDir, home } = options.sandbox;
  const operations = createPiSandboxOperations({ session });
  return {
    read: withSandboxPath({
      tool: createPiReadTool({ operations, workDir }),
      workDir,
      home,
    }),
    write: withPinnedSandboxPath({
      createTool: pinnedOperations =>
        createWriteTool(workDir, { operations: pinnedOperations }),
      operations,
      workDir,
      home,
    }),
    edit: withPinnedSandboxPath({
      createTool: pinnedOperations =>
        createEditTool(workDir, { operations: pinnedOperations }),
      operations,
      workDir,
      home,
    }),
    bash: withSandboxPath({
      tool: createPiBashTool({ session, workDir }),
      workDir,
      home,
    }),
    grep: withSandboxPath({
      tool: createPiGrepTool({ session, workDir }),
      workDir,
      home,
    }),
    find: withPinnedSandboxDirectoryPath({
      createTool: pinnedOperations =>
        createFindTool(workDir, { operations: pinnedOperations }),
      operations,
      workDir,
      home,
    }),
    ls: withPinnedSandboxDirectoryPath({
      createTool: pinnedOperations =>
        createLsTool(workDir, { operations: pinnedOperations }),
      operations,
      workDir,
      home,
    }),
  };
}
