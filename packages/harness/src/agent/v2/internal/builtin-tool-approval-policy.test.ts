import { describe, expect, test } from 'vitest';
import {
  evaluateBuiltinToolApprovalPolicy,
  validateBuiltinToolApprovalPolicy,
} from './builtin-tool-approval-policy';

describe('validateBuiltinToolApprovalPolicy', () => {
  test('defaults to not-applicable when policy is undefined', () => {
    expect(validateBuiltinToolApprovalPolicy({ policy: undefined })).toEqual({
      status: { type: 'not-applicable' },
      overrides: {},
    });
  });

  test('rejects invalid keys, file path prefixes, and command rules', () => {
    expect(() =>
      validateBuiltinToolApprovalPolicy({
        policy: { status: 'approved', unknown: true } as never,
      }),
    ).toThrow('`builtinToolApprovalPolicy.unknown` is not supported');

    expect(() =>
      validateBuiltinToolApprovalPolicy({
        policy: {
          status: 'user-approval',
          overrides: {
            fileReads: {
              status: 'user-approval',
              rules: [{ path: 'relative/*.ts' as never, status: 'approved' }],
            },
          },
        },
      }),
    ).toThrow("must start with '/', '$WORKDIR/', or '$HOME/'");

    expect(() =>
      validateBuiltinToolApprovalPolicy({
        policy: {
          status: 'user-approval',
          overrides: {
            bashCommands: {
              status: 'user-approval',
              rules: [
                {
                  prefix: ['git'],
                  exact: ['git'],
                  status: 'approved',
                } as never,
              ],
            },
          },
        },
      }),
    ).toThrow('must specify exactly one of `prefix` or `exact`');
  });
});

describe('evaluateBuiltinToolApprovalPolicy', () => {
  const policy = validateBuiltinToolApprovalPolicy({
    policy: {
      status: 'user-approval',
      overrides: {
        bashCommands: {
          status: 'user-approval',
          rules: [
            { prefix: ['git', 'commit'], status: 'denied' },
            { prefix: ['git', ['diff', 'status']], status: 'approved' },
            { prefix: ['pnpm', 'check'], status: 'approved' },
          ],
        },
        fileEdits: {
          status: 'user-approval',
          rules: [
            { path: '$WORKDIR/**', status: 'approved' },
            { path: '$WORKDIR/**/AGENTS.md', status: 'user-approval' },
            { path: '$WORKDIR/**/skills/**', status: 'user-approval' },
            { path: '/**/.env*', status: 'denied' },
          ],
        },
        fileReads: {
          status: 'user-approval',
          rules: [
            { path: '$WORKDIR/**', status: 'approved' },
            { path: '/**/.env*', status: 'denied' },
          ],
        },
      },
    },
  });

  const getWorkDir = async () => '/workspace/project';
  const getHomeDir = async () => '/home/user';

  test('resolves overlapping file rules with last-match-wins', async () => {
    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'editFile', filePath: 'src/app.ts' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'approved' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'editFile', filePath: 'AGENTS.md' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'user-approval' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'readFile', filePath: '.env.local' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'denied' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'readFile', filePath: '../outside.txt' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'user-approval' });
  });

  test('evaluates patchFiles across all paths with most-restrictive-wins', async () => {
    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: {
          kind: 'patchFiles',
          filePaths: ['src/a.ts', 'src/b.ts'],
        },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'approved' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: {
          kind: 'patchFiles',
          filePaths: ['src/a.ts', 'AGENTS.md'],
        },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'user-approval' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: {
          kind: 'patchFiles',
          filePaths: ['src/a.ts', '.env'],
        },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'denied' });
  });

  test('falls back to top-level status for glob, grep, and unmapped tools', async () => {
    for (const canonicalTool of [
      { kind: 'glob' as const, pattern: '**/*.ts' },
      { kind: 'grep' as const, pattern: 'API_KEY' },
      undefined,
    ]) {
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool,
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
    }
  });
});
