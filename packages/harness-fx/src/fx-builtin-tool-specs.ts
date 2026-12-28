import type { JSONSchema7 } from '@ai-sdk/provider';

/*
 * Hand-copied definitions of fx's kernel tools: their names, descriptions
 * and input schemas, as fx ships them in the release libfx 0.0.16 was built
 * from (fx v0.0.16). libfx does not export these definitions, so they cannot
 * be imported and must be kept up to date manually: whenever the `libfx`
 * dependency is updated, compare every definition in this file against the
 * fx release the new libfx version was built from, update the definitions,
 * and bump `FX_BUILTIN_TOOL_SPECS_LIBFX_VERSION`. A test fails as soon as
 * the installed libfx version differs from that constant.
 *
 * Sources at the pinned release:
 * - https://github.com/vercel-labs/fx/blob/v0.0.16/src/builtins/tools.zig
 *   (descriptions, input schemas, `advertisement_order`)
 * - https://github.com/vercel-labs/fx/blob/v0.0.16/src/core/terminal/contracts.zig
 *   (`max_command_bytes`, the `maxLength` of the shell's `command`)
 * - https://github.com/vercel-labs/fx/blob/v0.0.16/src/core/execution/managed_execution_contract.zig
 *   (`max_wait_ceiling_ms`, the `maximum` of the shell's `yield_time_ms`)
 * - https://github.com/vercel-labs/fx/blob/v0.0.16/src/core/tooling/model_tool_schema.zig
 *   (JSON Schema key order: `type`, `properties`, `additionalProperties`,
 *   `required` for objects and `type`, `enum`, `minLength`, `maxLength`,
 *   `minimum`, `maximum`, `description` for properties)
 *
 * Everything is copied verbatim, except for parts of the shell tool's
 * description, which are documented where they differ.
 */

/**
 * Version of libfx whose fx release the definitions in this file mirror.
 */
export const FX_BUILTIN_TOOL_SPECS_LIBFX_VERSION = '0.0.21';

/**
 * Name of one of fx's kernel tools.
 */
export type FxBuiltinToolName =
  | 'read_file'
  | 'glob_files'
  | 'grep_files'
  | 'edit_file'
  | 'write_file'
  | 'shell';

/**
 * Input of a `read_file` call.
 */
export type FxReadFileInput = {
  /**
   * File path relative to the workspace root, or an external path.
   */
  path: string;

  /**
   * 1-based first line to return.
   */
  start_line?: number;

  /**
   * Number of lines to return.
   */
  line_count?: number;
};

/**
 * Input of a `glob_files` call.
 */
export type FxGlobFilesInput = {
  /**
   * Glob pattern to match.
   */
  pattern: string;

  /**
   * Search root.
   */
  path?: string;

  /**
   * Whether to list matching paths or only count them.
   */
  mode?: 'matches' | 'count';
};

/**
 * Input of a `grep_files` call.
 */
export type FxGrepFilesInput = {
  /**
   * Literal text to search for.
   */
  pattern: string;

  /**
   * Search root.
   */
  path?: string;

  /**
   * Glob pattern that candidate file paths must match.
   */
  include?: string;

  /**
   * Whether to search case-insensitively.
   */
  case_insensitive?: boolean;

  /**
   * Output mode.
   */
  mode?: 'matches' | 'files_with_matches' | 'count';

  /**
   * Maximum number of results to return.
   */
  head_limit?: number;

  /**
   * Zero-based result offset.
   */
  offset?: number;

  /**
   * Number of lines before and after each match.
   */
  context_lines?: number;
};

/**
 * Input of an `edit_file` call.
 */
export type FxEditFileInput = {
  /**
   * File path relative to the workspace root, or an external path.
   */
  path: string;

  /**
   * Exact text to replace, which must occur exactly once.
   */
  old_string: string;

  /**
   * Replacement text.
   */
  new_string: string;
};

/**
 * Input of a `write_file` call.
 */
export type FxWriteFileInput = {
  /**
   * File path relative to the workspace root, or an external path.
   */
  path: string;

  /**
   * Complete file contents.
   */
  content: string;
};

/**
 * Input of a `shell` call.
 */
export type FxShellInput = {
  /**
   * Action to perform.
   */
  action: 'run' | 'interact' | 'stop';

  /**
   * Shell command to run.
   */
  command?: string;

  /**
   * Working directory of the command.
   */
  cwd?: string;

  /**
   * Whether to load the user's startup files.
   */
  profile?: 'clean' | 'user';

  /**
   * Observation window in milliseconds.
   */
  yield_time_ms?: number;

  /**
   * Deadline of the command in milliseconds.
   */
  timeout_ms?: number;

  /**
   * Execution handle returned by a previous run.
   */
  session_id?: string;

  /**
   * Whether to terminate immediately.
   */
  force?: boolean;
};

/**
 * Input of a call of each of fx's kernel tools, keyed by tool name.
 */
export type FxBuiltinToolInputs = {
  /**
   * Input of `read_file`.
   */
  read_file: FxReadFileInput;

  /**
   * Input of `glob_files`.
   */
  glob_files: FxGlobFilesInput;

  /**
   * Input of `grep_files`.
   */
  grep_files: FxGrepFilesInput;

  /**
   * Input of `edit_file`.
   */
  edit_file: FxEditFileInput;

  /**
   * Input of `write_file`.
   */
  write_file: FxWriteFileInput;

  /**
   * Input of `shell`.
   */
  shell: FxShellInput;
};

/**
 * Model-facing definition of one of fx's kernel tools.
 */
export type FxBuiltinToolSpec = {
  /**
   * Description shown to the model.
   */
  description: string;

  /**
   * JSON Schema of the tool's input.
   */
  inputSchema: JSONSchema7;
};

/*
 * fx's `path` field descriptions, shared by several tools. Copied from the
 * `read_file`, `write_file` and `edit_file` specs (FILE) and the `glob_files`
 * and `grep_files` specs (SEARCH_ROOT) in
 * https://github.com/vercel-labs/fx/blob/v0.0.16/src/builtins/tools.zig
 */
const FILE_PATH_DESCRIPTION = 'Relative to the workspace, or absolute.';

/*
 * Mirrors `read_file_description` and the `read_file` spec:
 * https://github.com/vercel-labs/fx/blob/v0.0.21/src/builtins/tools.zig
 * Omits `for_edit` because the sandbox `read_file` implementation does not
 * emit `edit_range` guard tokens.
 */
const READ_FILE_SPEC: FxBuiltinToolSpec = {
  description:
    'Read a text file as numbered lines, or view an image file (PNG, JPEG, GIF, WebP). For part of a large file, pass start_line and line_count.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: FILE_PATH_DESCRIPTION },
      start_line: {
        type: 'integer',
        minimum: 1,
        description: '1-based first line.',
      },
      line_count: {
        type: 'integer',
        minimum: 1,
      },
    },
    additionalProperties: false,
    required: ['path'],
  },
};

/*
 * Mirrors `glob_files_description` and the `glob_files` spec:
 * https://github.com/vercel-labs/fx/blob/v0.0.21/src/builtins/tools.zig
 */
const GLOB_FILES_SPEC: FxBuiltinToolSpec = {
  description:
    'Find files whose paths match a glob pattern. mode=count returns only the number of matches.',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Such as **/*.py or docs/*.md.',
      },
      path: {
        type: 'string',
        description: 'Directory to search. Defaults to the workspace.',
      },
      mode: {
        type: 'string',
        enum: ['matches', 'count'],
      },
    },
    required: ['pattern'],
  },
};

/*
 * Mirrors `grep_files_description` and the `grep_files` spec:
 * https://github.com/vercel-labs/fx/blob/v0.0.21/src/builtins/tools.zig
 */
const GREP_FILES_SPEC: FxBuiltinToolSpec = {
  description: 'Search file contents for literal text (not a regex).',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Literal text to find.',
      },
      path: {
        type: 'string',
        description: 'File or directory to search. Defaults to the workspace.',
      },
      include: {
        type: 'string',
        description: 'Only search files matching this glob, such as *.py.',
      },
      case_insensitive: {
        type: 'boolean',
      },
      mode: {
        type: 'string',
        enum: ['matches', 'files_with_matches', 'count'],
        description:
          'matches lists lines (default), files_with_matches lists paths, count gives totals.',
      },
      context_lines: {
        type: 'integer',
        minimum: 0,
        maximum: 5,
        description: 'Lines to show before and after each match.',
      },
      head_limit: {
        type: 'integer',
        minimum: 1,
        description: 'Maximum results.',
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'Results to skip, for paging.',
      },
    },
    additionalProperties: false,
    required: ['pattern'],
  },
};

/*
 * Mirrors `edit_file_description` and the `edit_file` spec:
 * https://github.com/vercel-labs/fx/blob/v0.0.21/src/builtins/tools.zig
 * Omits `edit_range` because the sandbox `read_file` and `edit_file`
 * implementations do not issue or validate `edit_range` guard tokens.
 */
const EDIT_FILE_SPEC: FxBuiltinToolSpec = {
  description:
    'Replace old_string with new_string in an existing file. old_string must match the file exactly, including whitespace, and appear exactly once. One reply has a limited number of output tokens: make at most a few edits in each reply, and split a large change across several replies.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: FILE_PATH_DESCRIPTION },
      old_string: {
        type: 'string',
        description:
          'Include enough surrounding text to identify the intended location uniquely.',
      },
      new_string: {
        type: 'string',
      },
    },
    required: ['path', 'old_string', 'new_string'],
  },
};

/*
 * Mirrors `write_file_description` and the `write_file` spec:
 * https://github.com/vercel-labs/fx/blob/v0.0.21/src/builtins/tools.zig
 */
const WRITE_FILE_SPEC: FxBuiltinToolSpec = {
  description:
    'Create a file, or overwrite one, with the complete content given. One reply has a limited number of output tokens: write a large file in parts, the first with write_file and the rest with edit_file in later replies.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: FILE_PATH_DESCRIPTION },
      content: {
        type: 'string',
      },
    },
    required: ['path', 'content'],
  },
};

/*
 * The shell tool's description, from `shell_process_description` at
 * https://github.com/vercel-labs/fx/blob/v0.0.20/src/builtins/tools.zig
 * with the Linux variant of `detach_command`. Parts of it describe fx's own
 * process manager and shell setup, which this adapter does not have: commands
 * run in the session's sandbox instead. The description below keeps every
 * sentence that stays accurate verbatim.
 */
const FX_SHELL_DESCRIPTION = [
  'Run a shell command.',
  "Each call starts a new shell without the user's startup files, so cd and export do not carry over.",
  'Every command completes in its run call: it runs until it exits or its timeout_ms elapses, so there is no owned session_id to use with action=interact or action=stop.',
  'In zsh, quote globs meant for another program.',
  'To list, find, or read files, use glob_files, grep_files, and read_file, not ls, find, grep, or cat.',
].join(' ');

/*
 * Mirrors the `shell` spec with fx's process-only schema, which drops the tty
 * fields (`shell_process_only`, built from `shell_process_properties`):
 * https://github.com/vercel-labs/fx/blob/v0.0.20/src/builtins/tools.zig
 */
const SHELL_SPEC: FxBuiltinToolSpec = {
  description: FX_SHELL_DESCRIPTION,
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['run', 'interact', 'stop'],
      },
      command: {
        type: 'string',
        description: 'For run.',
      },
      cwd: {
        type: 'string',
        description: 'For run. Defaults to the workspace.',
      },
      profile: {
        type: 'string',
        enum: ['clean', 'user'],
        description: "For run: clean skips the user's startup files.",
      },
      yield_time_ms: {
        type: 'integer',
        description:
          'For run and interact: how long to wait for output before returning. run waits up to 300000 (default 30000), interact up to 300000 (default 5000). For a command you expect to run longer than 30000 ms, set yield_time_ms to a little more than its expected time.',
      },
      timeout_ms: {
        type: 'integer',
        description:
          'For run: kill the command after this long. Only when asked for a deadline.',
      },
      session_id: {
        type: 'string',
        description: 'For interact and stop.',
      },
      force: {
        type: 'boolean',
        description: 'For stop: kill immediately.',
      },
    },
    additionalProperties: false,
    required: ['action'],
  },
};

/**
 * fx's kernel tools, keyed by name, in fx's advertisement order
 * (`advertisement_order` in fx's `tools.zig`).
 */
export const FX_BUILTIN_TOOL_SPECS: {
  readonly [NAME in FxBuiltinToolName]: FxBuiltinToolSpec;
} = {
  read_file: READ_FILE_SPEC,
  glob_files: GLOB_FILES_SPEC,
  grep_files: GREP_FILES_SPEC,
  edit_file: EDIT_FILE_SPEC,
  write_file: WRITE_FILE_SPEC,
  shell: SHELL_SPEC,
};
