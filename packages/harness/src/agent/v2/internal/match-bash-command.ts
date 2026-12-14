import { posix } from 'node:path';
import type { ResolvedToolApprovalStatus } from './tool-approval';

/**
 * Normalized token matcher for a single `argv` position: an array of exact
 * string alternatives.
 */
export type NormalizedBashCommandToken = readonly string[];

/**
 * Normalized bash command rule ready for matching against parsed `argv`
 * vectors.
 */
export type NormalizedBashCommandRule = {
  /**
   * Whether the rule matches a command prefix or the entire `argv`.
   */
  readonly matchType: 'prefix' | 'exact';

  /**
   * Normalized token alternatives for each position.
   */
  readonly tokens: readonly NormalizedBashCommandToken[];

  /**
   * Normalized approval status to apply when the rule matches.
   */
  readonly status: ResolvedToolApprovalStatus;
};

/**
 * Normalized `bashCommands` category policy.
 */
export type NormalizedBashCommandCategoryPolicy = {
  /**
   * Default approval status when no rule matches.
   */
  readonly status: ResolvedToolApprovalStatus;

  /**
   * Ordered rules evaluated top-to-bottom; the last matching rule wins.
   */
  readonly rules: readonly NormalizedBashCommandRule[];
};

/**
 * Result of parsing a shell command string under the strict allowlist.
 */
export type ParsedBashCommand =
  | {
      /**
       * Indicates the shell string parsed cleanly under the strict allowlist.
       */
      readonly ok: true;

      /**
       * Extracted simple commands as argument vectors.
       */
      readonly commands: ReadonlyArray<readonly string[]>;
    }
  | {
      /**
       * Indicates the shell string contained an unsupported or malformed
       * construct.
       */
      readonly ok: false;

      /**
       * Diagnostic reason explaining why parsing failed closed.
       */
      readonly reason: string;
    };

const ENV_ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*=/;

const SHELL_RESERVED_WORDS: ReadonlySet<string> = new Set([
  '!',
  '[[',
  ']]',
  'case',
  'coproc',
  'do',
  'done',
  'elif',
  'else',
  'esac',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'select',
  'then',
  'time',
  'until',
  'while',
]);

const SHELL_COMMAND_DISPATCH_BUILTINS: ReadonlySet<string> = new Set([
  '.',
  'builtin',
  'command',
  'eval',
  'exec',
  'source',
  'trap',
]);

/**
 * Returns whether an ASCII character code is a disallowed control character.
 */
function isDisallowedControlChar(code: number): boolean {
  return (
    (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
    code === 0x7f
  );
}

/**
 * Parses a shell command string into a sequence of simple `argv` commands
 * using a strict POSIX allowlist.
 *
 * Accepts plain words, single-quoted strings, double-quoted strings without
 * `$` or backticks, backslash escapes, and the compound separators `&&`, `||`,
 * `;`, `|`, and newlines. Any construct outside this allowlist (such as
 * redirections, command or variable substitutions, subshells, brace groups,
 * backgrounding `&`, comments, leading environment assignments, shell reserved
 * words or command-dispatch builtins in command position, or unclosed quotes)
 * fails closed with `{ ok: false }`.
 */
export function parseSimpleBashCommands(options: {
  /**
   * Raw shell command string from a built-in shell tool call.
   */
  command: string;
}): ParsedBashCommand {
  const { command } = options;
  const commands: string[][] = [];
  let currentCommand: string[] = [];
  let currentToken = '';
  let hasToken = false;
  let expectingCommandAfterOperator = false;
  let i = 0;

  const flushToken = (): void => {
    if (hasToken) {
      currentCommand.push(currentToken);
      currentToken = '';
      hasToken = false;
    }
  };

  const flushCommand = (options: {
    requireNonEmpty: boolean;
  }): string | undefined => {
    flushToken();
    if (currentCommand.length === 0) {
      return options.requireNonEmpty
        ? 'Empty command before control operator.'
        : undefined;
    }
    const commandName = currentCommand[0];
    if (ENV_ASSIGNMENT_PATTERN.test(commandName)) {
      return 'Leading environment variable assignments are not supported.';
    }
    if (commandName.startsWith('~')) {
      return 'Tilde expansion in command position is not supported.';
    }
    if (SHELL_RESERVED_WORDS.has(commandName)) {
      return `Shell reserved word '${commandName}' in command position is not supported.`;
    }
    if (SHELL_COMMAND_DISPATCH_BUILTINS.has(commandName)) {
      return `Shell command-dispatch builtin '${commandName}' in command position is not supported.`;
    }
    commands.push(currentCommand);
    currentCommand = [];
    return undefined;
  };

  while (i < command.length) {
    const ch = command[i];
    const code = command.charCodeAt(i);

    if (isDisallowedControlChar(code)) {
      return { ok: false, reason: 'Control characters are not supported.' };
    }

    if (ch === ' ' || ch === '\t' || ch === '\r') {
      flushToken();
      i += 1;
      continue;
    }

    if (ch === '\n' || ch === ';') {
      if (
        expectingCommandAfterOperator &&
        currentCommand.length === 0 &&
        !hasToken
      ) {
        return { ok: false, reason: 'Unexpected separator after operator.' };
      }
      const error = flushCommand({ requireNonEmpty: false });
      if (error != null) return { ok: false, reason: error };
      expectingCommandAfterOperator = false;
      i += 1;
      continue;
    }

    if (ch === '&') {
      if (command[i + 1] === '&') {
        const error = flushCommand({ requireNonEmpty: true });
        if (error != null) return { ok: false, reason: error };
        expectingCommandAfterOperator = true;
        i += 2;
        continue;
      }
      return {
        ok: false,
        reason:
          'Background execution or redirection with `&` is not supported.',
      };
    }

    if (ch === '|') {
      if (command[i + 1] === '&') {
        return {
          ok: false,
          reason: 'Combined stderr pipe `|&` is not supported.',
        };
      }
      const error = flushCommand({ requireNonEmpty: true });
      if (error != null) return { ok: false, reason: error };
      expectingCommandAfterOperator = true;
      i += command[i + 1] === '|' ? 2 : 1;
      continue;
    }

    if (
      ch === '$' ||
      ch === '`' ||
      ch === '>' ||
      ch === '<' ||
      ch === '(' ||
      ch === ')' ||
      ch === '{' ||
      ch === '}' ||
      ch === '*' ||
      ch === '?' ||
      ch === '[' ||
      ch === ']'
    ) {
      return {
        ok: false,
        reason: `Shell operator '${ch}' is not supported by structured command matching.`,
      };
    }

    if (ch === '#' && !hasToken) {
      return { ok: false, reason: 'Shell comments are not supported.' };
    }

    if (ch === "'") {
      hasToken = true;
      i += 1;
      let closed = false;
      while (i < command.length) {
        if (command[i] === "'") {
          closed = true;
          i += 1;
          break;
        }
        if (isDisallowedControlChar(command.charCodeAt(i))) {
          return { ok: false, reason: 'Control characters are not supported.' };
        }
        currentToken += command[i];
        i += 1;
      }
      if (!closed) {
        return { ok: false, reason: 'Unterminated single-quoted string.' };
      }
      expectingCommandAfterOperator = false;
      continue;
    }

    if (ch === '"') {
      hasToken = true;
      i += 1;
      let closed = false;
      while (i < command.length) {
        const inner = command[i];
        if (inner === '"') {
          closed = true;
          i += 1;
          break;
        }
        if (inner === '$' || inner === '`') {
          return {
            ok: false,
            reason: `Shell expansion '${inner}' inside double quotes is not supported.`,
          };
        }
        if (inner === '\\') {
          if (i + 1 >= command.length) {
            return {
              ok: false,
              reason: 'Trailing backslash inside double quotes.',
            };
          }
          const next = command[i + 1];
          if (next === '"' || next === '\\' || next === '\n') {
            if (next !== '\n') currentToken += next;
            i += 2;
            continue;
          }
          currentToken += '\\';
          i += 1;
          continue;
        }
        if (isDisallowedControlChar(command.charCodeAt(i))) {
          return { ok: false, reason: 'Control characters are not supported.' };
        }
        currentToken += inner;
        i += 1;
      }
      if (!closed) {
        return { ok: false, reason: 'Unterminated double-quoted string.' };
      }
      expectingCommandAfterOperator = false;
      continue;
    }

    if (ch === '\\') {
      if (i + 1 >= command.length) {
        return { ok: false, reason: 'Trailing backslash is not supported.' };
      }
      const next = command[i + 1];
      if (next === '\n') {
        i += 2;
        continue;
      }
      if (isDisallowedControlChar(command.charCodeAt(i + 1))) {
        return { ok: false, reason: 'Control characters are not supported.' };
      }
      hasToken = true;
      currentToken += next;
      expectingCommandAfterOperator = false;
      i += 2;
      continue;
    }

    hasToken = true;
    currentToken += ch;
    expectingCommandAfterOperator = false;
    i += 1;
  }

  if (
    expectingCommandAfterOperator &&
    currentCommand.length === 0 &&
    !hasToken
  ) {
    return {
      ok: false,
      reason: 'Trailing control operator without a following command.',
    };
  }

  const finalError = flushCommand({ requireNonEmpty: false });
  if (finalError != null) return { ok: false, reason: finalError };

  if (commands.length === 0) {
    return { ok: false, reason: 'Command is empty.' };
  }

  return { ok: true, commands };
}

/**
 * Matches one actual `argv` token against a list of expected alternatives.
 */
function matchSingleToken(options: {
  actual: string;
  alternatives: NormalizedBashCommandToken;
  isCommandName: boolean;
  isDenyRule: boolean;
}): boolean {
  const { actual, alternatives, isCommandName, isDenyRule } = options;
  for (const expected of alternatives) {
    if (actual === expected) return true;
    if (
      isCommandName &&
      isDenyRule &&
      !expected.includes('/') &&
      actual.startsWith('/') &&
      posix.basename(actual) === expected
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Returns whether a parsed simple command `argv` satisfies a normalized bash
 * command rule.
 */
function matchesBashCommandRule(options: {
  argv: readonly string[];
  rule: NormalizedBashCommandRule;
}): boolean {
  const { argv, rule } = options;
  if (rule.matchType === 'exact') {
    if (argv.length !== rule.tokens.length) return false;
  } else if (argv.length < rule.tokens.length) {
    return false;
  }

  const isDenyRule = rule.status.type === 'denied';
  for (let i = 0; i < rule.tokens.length; i += 1) {
    if (
      !matchSingleToken({
        actual: argv[i],
        alternatives: rule.tokens[i],
        isCommandName: i === 0,
        isDenyRule,
      })
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the approval status for a single parsed simple command `argv`,
 * applying the last matching rule in `categoryPolicy.rules` or falling back to
 * `categoryPolicy.status`.
 */
export function evaluateSingleBashCommand(options: {
  /**
   * Parsed argument vector of one simple command.
   */
  argv: readonly string[];

  /**
   * Normalized `bashCommands` category policy.
   */
  categoryPolicy: NormalizedBashCommandCategoryPolicy;
}): ResolvedToolApprovalStatus {
  const { argv, categoryPolicy } = options;
  let decision = categoryPolicy.status;
  for (const rule of categoryPolicy.rules) {
    if (matchesBashCommandRule({ argv, rule })) {
      decision = rule.status;
    }
  }
  return decision;
}

/**
 * Evaluates a raw shell command string against a normalized `bashCommands`
 * category policy.
 *
 * Compound commands are split into simple commands, each evaluated
 * independently, and combined with most-restrictive-wins (`denied` >
 * `user-approval` > `approved` > `not-applicable`). Unanalyzable commands fail
 * closed to the most restrictive status declared in `categoryPolicy` (across
 * `categoryPolicy.status` and `categoryPolicy.rules`).
 */
export function evaluateBashCommandPolicy(options: {
  /**
   * Raw shell command string.
   */
  command: string;

  /**
   * Normalized `bashCommands` category policy.
   */
  categoryPolicy: NormalizedBashCommandCategoryPolicy;

  /**
   * Combines per-subcommand approval statuses with most-restrictive-wins.
   */
  combineStatuses: (options: {
    statuses: readonly ResolvedToolApprovalStatus[];
  }) => ResolvedToolApprovalStatus;
}): ResolvedToolApprovalStatus {
  const { command, categoryPolicy, combineStatuses } = options;
  if (categoryPolicy.rules.length === 0) {
    return categoryPolicy.status;
  }
  const parsed = parseSimpleBashCommands({ command });
  if (!parsed.ok) {
    return combineStatuses({
      statuses: [
        categoryPolicy.status,
        ...categoryPolicy.rules.map(rule => rule.status),
      ],
    });
  }
  const statuses = parsed.commands.map(argv =>
    evaluateSingleBashCommand({ argv, categoryPolicy }),
  );
  return combineStatuses({ statuses });
}
