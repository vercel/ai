import { describe, expect, test } from 'vitest';
import { mostRestrictiveApprovalStatus } from './builtin-tool-approval-policy';
import {
  evaluateBashCommandPolicy,
  parseSimpleBashCommands,
  type NormalizedBashCommandCategoryPolicy,
} from './match-bash-command';

describe('parseSimpleBashCommands', () => {
  test('parses simple and compound commands with quotes and escapes', () => {
    expect(
      parseSimpleBashCommands({
        command: `git status && git commit -m "fix: 'all'" | head -n 5; pnpm check`,
      }),
    ).toEqual({
      ok: true,
      commands: [
        ['git', 'status'],
        ['git', 'commit', '-m', "fix: 'all'"],
        ['head', '-n', '5'],
        ['pnpm', 'check'],
      ],
    });
  });

  test.each([
    'git diff > .env',
    'git diff >> .env',
    'pnpm check $(rm -rf /)',
    'pnpm check `whoami`',
    'pnpm check "$HOME"',
    '(git status)',
    '{ git status; }',
    'git status &',
    'CI=1 pnpm check',
    'git status # comment',
    'git commit -m "unterminated',
    "git commit -m 'unterminated",
    'git status &&',
    '',
    'if rm -rf target; then true; fi',
    'true && ! rm -rf target',
    '! rm -rf target',
    'time rm -rf target',
    'while rm -rf target; do break; done',
    'until rm -rf target; do break; done',
    'for x in a; do rm -rf target; done',
    'select x in a; do rm -rf target; done',
    'case x in x) rm -rf target ;; esac',
    'coproc rm -rf target',
    '[[ -f target ]]',
    'command rm -rf target',
    'command -p rm -rf target',
    "'command' rm -rf target",
    '\\command rm -rf target',
    'builtin eval "rm -rf target"',
    'eval "rm -rf target"',
    'exec rm -rf target',
    'source ./script.sh',
    '. ./script.sh',
    'trap "rm -rf target" EXIT',
  ])('fails closed on unanalyzable shell construct: %s', command => {
    expect(parseSimpleBashCommands({ command }).ok).toBe(false);
  });

  test('allows shell reserved words and command-dispatch builtins in argument positions', () => {
    expect(
      parseSimpleBashCommands({
        command: 'git diff . && echo if then fi time command eval exec source',
      }),
    ).toEqual({
      ok: true,
      commands: [
        ['git', 'diff', '.'],
        [
          'echo',
          'if',
          'then',
          'fi',
          'time',
          'command',
          'eval',
          'exec',
          'source',
        ],
      ],
    });
  });
});

describe('evaluateBashCommandPolicy', () => {
  const categoryPolicy: NormalizedBashCommandCategoryPolicy = {
    status: { type: 'user-approval' },
    rules: [
      {
        matchType: 'prefix',
        tokens: [['git'], ['commit']],
        status: { type: 'denied' },
      },
      {
        matchType: 'prefix',
        tokens: [['git'], ['diff', 'status']],
        status: { type: 'approved' },
      },
      {
        matchType: 'prefix',
        tokens: [['pnpm'], ['check']],
        status: { type: 'approved' },
      },
      { matchType: 'exact', tokens: [['pwd']], status: { type: 'approved' } },
    ],
  };

  const evaluate = (command: string) =>
    evaluateBashCommandPolicy({
      command,
      categoryPolicy,
      combineStatuses: mostRestrictiveApprovalStatus,
    });

  test('matches bare prefix, prefix with args, alternatives, and exact rules', () => {
    expect(evaluate('pnpm check')).toEqual({ type: 'approved' });
    expect(evaluate('pnpm check --fix')).toEqual({ type: 'approved' });
    expect(evaluate('pnpm checkout')).toEqual({ type: 'user-approval' });
    expect(evaluate('git diff src/index.ts')).toEqual({ type: 'approved' });
    expect(evaluate('git status')).toEqual({ type: 'approved' });
    expect(evaluate('pwd')).toEqual({ type: 'approved' });
    expect(evaluate('pwd -P')).toEqual({ type: 'user-approval' });
  });

  test('combines compound commands with most-restrictive-wins', () => {
    expect(evaluate('git status && git diff')).toEqual({ type: 'approved' });
    expect(evaluate('git diff && rm -rf /')).toEqual({ type: 'user-approval' });
    expect(evaluate('pnpm check && git commit -m "x"')).toEqual({
      type: 'denied',
    });
  });

  test('fails closed to most restrictive category status on redirections and substitutions', () => {
    expect(evaluate('git diff > .env')).toEqual({ type: 'denied' });
    expect(evaluate('pnpm check $(cat .env)')).toEqual({
      type: 'denied',
    });

    const userApprovalOnlyPolicy: NormalizedBashCommandCategoryPolicy = {
      status: { type: 'user-approval' },
      rules: [
        {
          matchType: 'prefix',
          tokens: [['git'], ['diff', 'status']],
          status: { type: 'approved' },
        },
      ],
    };
    expect(
      evaluateBashCommandPolicy({
        command: 'git diff > .env',
        categoryPolicy: userApprovalOnlyPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      }),
    ).toEqual({ type: 'user-approval' });
  });

  test('prevents bypassing deny or user-approval rules when category default is approved', () => {
    const approvedWithDenyPolicy: NormalizedBashCommandCategoryPolicy = {
      status: { type: 'approved' },
      rules: [
        {
          matchType: 'prefix',
          tokens: [['rm']],
          status: { type: 'denied' },
        },
      ],
    };

    const evaluateApprovedWithDeny = (command: string) =>
      evaluateBashCommandPolicy({
        command,
        categoryPolicy: approvedWithDenyPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      });

    expect(evaluateApprovedWithDeny('ls -la')).toEqual({ type: 'approved' });
    expect(evaluateApprovedWithDeny('rm -rf target')).toEqual({
      type: 'denied',
    });
    for (const bypass of [
      'rm -rf target > /dev/null',
      'rm -rf target $(true)',
      'if rm -rf target; then true; fi',
      'command rm -rf target',
      'eval "rm -rf target"',
      'exec rm -rf target',
      'time rm -rf target',
      '! rm -rf target',
      'source ./script.sh',
      '. ./script.sh',
    ]) {
      expect(evaluateApprovedWithDeny(bypass)).toEqual({ type: 'denied' });
    }

    const approvedWithUserApprovalPolicy: NormalizedBashCommandCategoryPolicy =
      {
        status: { type: 'approved' },
        rules: [
          {
            matchType: 'prefix',
            tokens: [['git'], ['push']],
            status: { type: 'user-approval' },
          },
        ],
      };
    expect(
      evaluateBashCommandPolicy({
        command: 'git push > /dev/null',
        categoryPolicy: approvedWithUserApprovalPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      }),
    ).toEqual({ type: 'user-approval' });
    expect(
      evaluateBashCommandPolicy({
        command: 'command git push',
        categoryPolicy: approvedWithUserApprovalPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      }),
    ).toEqual({ type: 'user-approval' });

    const approvedWithoutRulesPolicy: NormalizedBashCommandCategoryPolicy = {
      status: { type: 'approved' },
      rules: [],
    };
    expect(
      evaluateBashCommandPolicy({
        command: 'echo hi > /tmp/out',
        categoryPolicy: approvedWithoutRulesPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      }),
    ).toEqual({ type: 'approved' });
  });

  test('matches absolute binary paths on deny rules but not relative paths on allow rules', () => {
    expect(evaluate('/usr/bin/git commit -m "x"')).toEqual({ type: 'denied' });
    expect(evaluate('./git status')).toEqual({ type: 'user-approval' });
  });

  test('fails closed on unquoted shell glob metacharacters while allowing quoted literals', () => {
    const denyRmPolicy: NormalizedBashCommandCategoryPolicy = {
      status: { type: 'approved' },
      rules: [
        {
          matchType: 'prefix',
          tokens: [['rm']],
          status: { type: 'denied' },
        },
      ],
    };

    for (const command of [
      '/bin/r? -rf target',
      '/usr/bin/r[m] -rf target',
      '/bin/r* -rf target',
      'rm -rf target*',
    ]) {
      expect(parseSimpleBashCommands({ command }).ok).toBe(false);
      expect(
        evaluateBashCommandPolicy({
          command,
          categoryPolicy: denyRmPolicy,
          combineStatuses: mostRestrictiveApprovalStatus,
        }),
      ).toEqual({ type: 'denied' });
    }

    expect(parseSimpleBashCommands({ command: "echo '*.ts'" })).toEqual({
      ok: true,
      commands: [['echo', '*.ts']],
    });
  });

  test('fails closed on carriage returns so relative pathnames cannot match approved prefixes', () => {
    const allowLsPolicy: NormalizedBashCommandCategoryPolicy = {
      status: { type: 'user-approval' },
      rules: [
        {
          matchType: 'prefix',
          tokens: [['ls']],
          status: { type: 'approved' },
        },
      ],
    };

    expect(parseSimpleBashCommands({ command: 'ls\r/evil' }).ok).toBe(false);
    expect(
      evaluateBashCommandPolicy({
        command: 'ls\r/evil',
        categoryPolicy: allowLsPolicy,
        combineStatuses: mostRestrictiveApprovalStatus,
      }),
    ).toEqual({ type: 'user-approval' });
  });
});
