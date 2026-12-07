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
  ])('fails closed on unanalyzable shell construct: %s', command => {
    expect(parseSimpleBashCommands({ command }).ok).toBe(false);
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

  test('fails closed to category default on redirections and substitutions', () => {
    expect(evaluate('git diff > .env')).toEqual({ type: 'user-approval' });
    expect(evaluate('pnpm check $(cat .env)')).toEqual({
      type: 'user-approval',
    });
  });

  test('matches absolute binary paths on deny rules but not relative paths on allow rules', () => {
    expect(evaluate('/usr/bin/git commit -m "x"')).toEqual({ type: 'denied' });
    expect(evaluate('./git status')).toEqual({ type: 'user-approval' });
  });
});
