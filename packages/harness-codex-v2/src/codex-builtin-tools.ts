import type { HarnessV2BuiltinTool } from '@ai-sdk/harness';
import { jsonSchema } from '@ai-sdk/provider-utils';

/**
 * Input of a shell command that Codex runs.
 */
export type CodexShellInput = {
  /**
   * Command line as Codex runs it, including its shell wrapper.
   */
  command: string;

  /**
   * Absolute working directory of the command.
   */
  cwd: string;
};

/**
 * Input of a patch that Codex applies.
 */
export type CodexApplyPatchInput = {
  /**
   * Changes of the patch, one per file.
   */
  changes: Array<{
    /**
     * Absolute path of the changed file.
     */
    path: string;

    /**
     * Kind of the change, as Codex reports it.
     */
    kind: unknown;

    /**
     * Unified diff of the change.
     */
    diff?: string;
  }>;
};

/**
 * Output schema of the built-in tools. Codex reports each tool's output in
 * its own shape.
 */
const OUTPUT_SCHEMA = jsonSchema<unknown>({});

/**
 * Codex's built-in tools that the host gates, keyed by the names Codex uses.
 * Codex runs them itself and asks for approval before each call; neither
 * runs again after an interrupted execution.
 */
export const CODEX_BUILTIN_TOOLS = {
  shell: {
    type: 'harness-builtin',
    description: 'Runs a shell command in the sandbox.',
    inputSchema: jsonSchema<CodexShellInput>({
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The command line' },
        cwd: { type: 'string', description: 'The working directory' },
      },
      required: ['command', 'cwd'],
    }),
    outputSchema: OUTPUT_SCHEMA,
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => getShellScript(input.command),
      getCwd: input => input.cwd,
    },
  } satisfies HarnessV2BuiltinTool<CodexShellInput>,
  apply_patch: {
    type: 'harness-builtin',
    description: 'Creates, edits, or deletes files with a patch.',
    inputSchema: jsonSchema<CodexApplyPatchInput>({
      type: 'object',
      properties: {
        changes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              kind: {},
              diff: { type: 'string' },
            },
            required: ['path', 'kind'],
          },
        },
      },
      required: ['changes'],
    }),
    outputSchema: OUTPUT_SCHEMA,
    replay: 'never',
    canonicalTool: {
      kind: 'patchFiles',
      getFilePaths: input =>
        input.changes.flatMap(change => {
          const movePath = getMovePath(change.kind);
          return movePath == null ? [change.path] : [change.path, movePath];
        }),
    },
  } satisfies HarnessV2BuiltinTool<CodexApplyPatchInput>,
};

/**
 * Returns the path that a change of a patch moves its file to, if any. Codex
 * reports a move as an update with a `move_path`, and the file rules must see
 * both paths.
 */
function getMovePath(kind: unknown): string | undefined {
  if (typeof kind !== 'object' || kind == null) return undefined;
  const movePath = (kind as { move_path?: unknown }).move_path;
  return typeof movePath === 'string' ? movePath : undefined;
}

/**
 * Name of one of Codex's built-in tools.
 */
export type CodexBuiltinToolName = keyof typeof CODEX_BUILTIN_TOOLS;

/**
 * Shells that Codex wraps commands in, at their standard paths. A shell at
 * another path may be a program that the model wrote, so its script is not
 * what runs.
 */
const SHELL_PATHS = new Set([
  '/bin/bash',
  '/bin/sh',
  '/bin/zsh',
  '/usr/bin/bash',
  '/usr/bin/sh',
  '/usr/bin/zsh',
]);

/**
 * Returns the script of a command line that Codex wrapped in a shell, e.g.
 * `pwd` for `/bin/bash -lc pwd`, so that approval rules match the command
 * the model asked for. Any other command line is returned as it is, which
 * the rules see as a single unknown command.
 */
export function getShellScript(command: string): string {
  const words = splitShellWords(command);
  if (
    words?.length === 3 &&
    SHELL_PATHS.has(words[0]!) &&
    (words[1] === '-lc' || words[1] === '-c')
  ) {
    return words[2]!;
  }
  return command;
}

/**
 * Splits a command line that Codex quoted into its words, or returns
 * nothing for a command line with anything else than plain, quoted, or
 * escaped words.
 */
function splitShellWords(command: string): string[] | undefined {
  const words: string[] = [];
  let word: string | undefined;
  let index = 0;
  while (index < command.length) {
    const char = command[index]!;
    if (char === ' ') {
      if (word != null) words.push(word);
      word = undefined;
      index++;
      continue;
    }
    word ??= '';
    if (char === "'") {
      const end = command.indexOf("'", index + 1);
      if (end === -1) return undefined;
      word += command.slice(index + 1, end);
      index = end + 1;
      continue;
    }
    if (char === '"') {
      index++;
      for (;;) {
        const quoted = command[index];
        if (quoted == null || quoted === '$' || quoted === '`') {
          return undefined;
        }
        index++;
        if (quoted === '"') break;
        if (quoted === '\\' && '\\"$`'.includes(command[index] ?? '')) {
          word += command[index];
          index++;
          continue;
        }
        word += quoted;
      }
      continue;
    }
    if (char === '\\') {
      const escaped = command[index + 1];
      if (escaped == null) return undefined;
      word += escaped;
      index += 2;
      continue;
    }
    if (!/[\w@%+=:,./-]/.test(char)) return undefined;
    word += char;
    index++;
  }
  if (word != null) words.push(word);
  return words;
}
