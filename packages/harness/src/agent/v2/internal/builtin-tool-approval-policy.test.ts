import { describe, expect, test, vi } from 'vitest';
import {
  evaluateBuiltinToolApprovalPolicy,
  resolveBuiltinToolApprovalPolicy,
  validateBuiltinToolApprovalPolicy,
} from './builtin-tool-approval-policy';
import {
  MAX_FILE_PATH_RULE_PATTERN_LENGTH,
  MAX_TOOL_FILE_PATH_LENGTH,
} from './match-file-path-glob';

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

describe('resolveBuiltinToolApprovalPolicy', () => {
  const getWorkDir = async () => '/workspace';
  const getHomeDir = async () => '/home/user';

  test('warns and normalizes allow-all to approved', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const policy = resolveBuiltinToolApprovalPolicy({
        permissionMode: 'allow-all',
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain(
        '`permissionMode` is deprecated with HarnessV2',
      );
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'shell', command: 'rm -rf /tmp/x' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'approved' });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('warns and normalizes allow-edits with AGENTS.md and .agents protection', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const policy = resolveBuiltinToolApprovalPolicy({
        permissionMode: 'allow-edits',
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'readFile', filePath: 'src/index.ts' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'approved' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'editFile', filePath: 'src/index.ts' },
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
          canonicalTool: {
            kind: 'writeFile',
            filePath: 'packages/foo/AGENTS.md',
          },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: {
            kind: 'writeFile',
            filePath: '.agents/skills/my-skill/SKILL.md',
          },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'shell', command: 'ls' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('warns and normalizes allow-reads', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const policy = resolveBuiltinToolApprovalPolicy({
        permissionMode: 'allow-reads',
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'readFile', filePath: 'src/index.ts' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'approved' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'editFile', filePath: 'src/index.ts' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'shell', command: 'ls' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('warns and ignores permissionMode when builtinToolApprovalPolicy is also set', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const policy = resolveBuiltinToolApprovalPolicy({
        permissionMode: 'allow-all',
        builtinToolApprovalPolicy: { status: 'denied' },
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain(
        '`permissionMode` is deprecated with HarnessV2; use `builtinToolApprovalPolicy` instead.',
      );
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: { kind: 'readFile', filePath: 'src/index.ts' },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'denied' });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('throws on invalid permissionMode when builtinToolApprovalPolicy is absent', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() =>
        resolveBuiltinToolApprovalPolicy({
          permissionMode: 'allow-nothing' as never,
        }),
      ).toThrow(
        "HarnessAgent: invalid `permissionMode` value 'allow-nothing'.",
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('enforces restrictive file rules across ASCII case and Unicode-folded variants without over-approving', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const allowEditsPolicy = resolveBuiltinToolApprovalPolicy({
        permissionMode: 'allow-edits',
      });

      for (const filePath of [
        'agents.md',
        'Agents.MD',
        'AGENT\u017f.md',
        '.AGENTS/skills/x/SKILL.md',
        '.agent\u017f/skills/x/SKILL.md',
      ]) {
        expect(
          await evaluateBuiltinToolApprovalPolicy({
            policy: allowEditsPolicy,
            canonicalTool: { kind: 'editFile', filePath },
            getWorkDir,
            getHomeDir,
          }),
        ).toEqual({ type: 'user-approval' });
      }

      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy: allowEditsPolicy,
          canonicalTool: {
            kind: 'editFile',
            filePath: 'docs/\u65e5\u672c\u8a9e.md',
          },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'approved' });
    } finally {
      warnSpy.mockRestore();
    }

    const denyAndAllowPolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'user-approval',
        overrides: {
          fileReads: {
            status: 'user-approval',
            rules: [
              { path: '$WORKDIR/**', status: 'approved' },
              { path: '/**/.env*', status: 'denied' },
              { path: '$HOME/.credentials/**', status: 'denied' },
            ],
          },
        },
      },
    });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: denyAndAllowPolicy,
        canonicalTool: { kind: 'readFile', filePath: '.ENV.LOCAL' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'denied' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: denyAndAllowPolicy,
        canonicalTool: {
          kind: 'readFile',
          filePath: '~/.CREDENTIALS/token.json',
        },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'denied' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: denyAndAllowPolicy,
        canonicalTool: {
          kind: 'readFile',
          filePath: '/WORKSPACE/PROJECT/src/app.ts',
        },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'user-approval' });

    const allowExceptionPolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'approved',
        overrides: {
          fileReads: {
            status: 'approved',
            rules: [
              { path: '$WORKDIR/secrets/**', status: 'denied' },
              { path: '$WORKDIR/secrets/public.txt', status: 'approved' },
            ],
          },
        },
      },
    });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: allowExceptionPolicy,
        canonicalTool: { kind: 'readFile', filePath: 'secrets/public.txt' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'approved' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: allowExceptionPolicy,
        canonicalTool: { kind: 'readFile', filePath: 'SECRETS/PUBLIC.TXT' },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'denied' });
  });

  test('rejects oversized file path rule patterns and fails closed on oversized tool paths', async () => {
    expect(() =>
      validateBuiltinToolApprovalPolicy({
        policy: {
          status: 'approved',
          overrides: {
            fileReads: {
              status: 'approved',
              rules: [
                {
                  path: `/${'a'.repeat(MAX_FILE_PATH_RULE_PATTERN_LENGTH)}` as never,
                  status: 'denied',
                },
              ],
            },
          },
        },
      }),
    ).toThrow(
      `exceeds the maximum length of ${MAX_FILE_PATH_RULE_PATTERN_LENGTH} characters`,
    );

    const denyEnvPolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'approved',
        overrides: {
          fileReads: {
            status: 'approved',
            rules: [{ path: '/**/.env*', status: 'denied' }],
          },
        },
      },
    });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: denyEnvPolicy,
        canonicalTool: {
          kind: 'readFile',
          filePath: `/${'a'.repeat(MAX_TOOL_FILE_PATH_LENGTH)}`,
        },
        getWorkDir,
        getHomeDir,
      }),
    ).toEqual({ type: 'denied' });
  });

  test('rejects category overrides when the harness declares no matching built-in tool', () => {
    const shellOnlyTools = {
      shell: {
        type: 'harness-builtin' as const,
        description: 'Run shell commands.',
        inputSchema: {} as never,
        canonicalTool: {
          kind: 'shell' as const,
          getCommand: () => 'ls',
        },
      },
    };

    expect(() =>
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            fileReads: { status: 'denied' },
          },
        },
      }),
    ).toThrow(
      "HarnessAgent: harness 'shell-only' has no built-in file-read tool, so `builtinToolApprovalPolicy.overrides.fileReads` cannot be enforced. Configure `overrides.bashCommands` instead.",
    );

    expect(() =>
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            fileEdits: { status: 'denied' },
          },
        },
      }),
    ).toThrow(
      "HarnessAgent: harness 'shell-only' has no built-in file-edit tool, so `builtinToolApprovalPolicy.overrides.fileEdits` cannot be enforced. Configure `overrides.bashCommands` instead.",
    );

    expect(() =>
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'no-shell',
        builtinTools: {},
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            bashCommands: { status: 'denied' },
          },
        },
      }),
    ).toThrow(
      "HarnessAgent: harness 'no-shell' has no built-in shell tool, so `builtinToolApprovalPolicy.overrides.bashCommands` cannot be enforced.",
    );

    // Matching category succeeds.
    expect(() =>
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            bashCommands: { status: 'user-approval' },
          },
        },
      }),
    ).not.toThrow();

    // Legacy permissionMode without explicit builtinToolApprovalPolicy does not throw.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() =>
        resolveBuiltinToolApprovalPolicy({
          harnessId: 'shell-only',
          builtinTools: shellOnlyTools,
          permissionMode: 'allow-reads',
        }),
      ).not.toThrow();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
