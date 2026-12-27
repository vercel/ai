import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  allowsUngatedBuiltinTools,
  evaluateBuiltinToolApprovalPolicy,
  getUnsupportedRestrictiveBuiltinToolApprovalPolicyError,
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
        'AGE\u200cNTS.md',
        '.AGENTS/skills/x/SKILL.md',
        '.agent\u017f/skills/x/SKILL.md',
        '.ag\u200cents/skills/x/SKILL.md',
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

      for (const filePath of [
        'r\u00e9sum\u00e9.md',
        '新文件.txt',
        'caf\u00e9/notes.md',
        'docs/\u65e5\u672c\u8a9e.md',
      ]) {
        expect(
          await evaluateBuiltinToolApprovalPolicy({
            policy: allowEditsPolicy,
            canonicalTool: {
              kind: 'editFile',
              filePath,
            },
            getWorkDir,
            getHomeDir,
          }),
        ).toEqual({ type: 'approved' });
      }

      const nfcRulePolicy = validateBuiltinToolApprovalPolicy({
        policy: {
          status: 'user-approval',
          overrides: {
            fileEdits: {
              status: 'user-approval',
              rules: [
                { path: '$WORKDIR/caf\u00e9/**', status: 'approved' },
                { path: '$WORKDIR/caf\u00e9/secret/**', status: 'denied' },
              ],
            },
          },
        },
      });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy: nfcRulePolicy,
          canonicalTool: {
            kind: 'editFile',
            filePath: 'cafe\u0301/notes.md',
          },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy: nfcRulePolicy,
          canonicalTool: {
            kind: 'editFile',
            filePath: 'cafe\u0301/secret/notes.md',
          },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'denied' });
      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy: nfcRulePolicy,
          canonicalTool: {
            kind: 'editFile',
            filePath: 'CAF\u00c9/notes.md',
          },
          getWorkDir,
          getHomeDir,
        }),
      ).toEqual({ type: 'user-approval' });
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

  test('warns on category overrides when the harness declares no matching built-in tool', () => {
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

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            fileReads: { status: 'denied' },
          },
        },
      });
      expect(warnSpy).toHaveBeenLastCalledWith(
        "[@ai-sdk/harness] HarnessAgent: harness 'shell-only' has no built-in file-read tool, so `builtinToolApprovalPolicy.overrides.fileReads` cannot be enforced. Configure `overrides.bashCommands` instead.",
      );

      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            fileEdits: { status: 'denied' },
          },
        },
      });
      expect(warnSpy).toHaveBeenLastCalledWith(
        "[@ai-sdk/harness] HarnessAgent: harness 'shell-only' has no built-in file-edit tool, so `builtinToolApprovalPolicy.overrides.fileEdits` cannot be enforced. Configure `overrides.bashCommands` instead.",
      );

      resolveBuiltinToolApprovalPolicy({
        harnessId: 'no-shell',
        builtinTools: {},
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            bashCommands: { status: 'denied' },
          },
        },
      });
      expect(warnSpy).toHaveBeenLastCalledWith(
        "[@ai-sdk/harness] HarnessAgent: harness 'no-shell' has no built-in shell tool, so `builtinToolApprovalPolicy.overrides.bashCommands` cannot be enforced.",
      );

      warnSpy.mockClear();
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            bashCommands: { status: 'user-approval' },
          },
        },
      });
      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockClear();
      resolveBuiltinToolApprovalPolicy({
        harnessId: 'shell-only',
        builtinTools: shellOnlyTools,
        permissionMode: 'allow-reads',
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);

      expect(
        getUnsupportedRestrictiveBuiltinToolApprovalPolicyError({
          harnessId: 'shell-only',
          builtinTools: shellOnlyTools,
          policy: validateBuiltinToolApprovalPolicy({
            policy: {
              status: 'approved',
              overrides: {
                fileReads: { status: 'denied' },
              },
            },
          }),
        }),
      ).toContain('overrides.fileReads');

      expect(
        getUnsupportedRestrictiveBuiltinToolApprovalPolicyError({
          harnessId: 'shell-only',
          builtinTools: shellOnlyTools,
          policy: validateBuiltinToolApprovalPolicy({
            policy: {
              status: 'approved',
              overrides: {
                fileReads: {
                  status: 'approved',
                  rules: [{ path: '/**/.env*', status: 'denied' }],
                },
              },
            },
          }),
        }),
      ).toContain('overrides.fileReads');

      expect(
        getUnsupportedRestrictiveBuiltinToolApprovalPolicyError({
          harnessId: 'shell-only',
          builtinTools: shellOnlyTools,
          policy: validateBuiltinToolApprovalPolicy({
            policy: {
              status: 'user-approval',
              overrides: {
                fileReads: { status: 'approved' },
              },
            },
          }),
        }),
      ).toBeUndefined();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

/**
 * Creates a sandbox session whose canonical-path probe echoes every resolved
 * path, so canonical evaluation mirrors lexical evaluation.
 */
function createCanonicalSandboxSession(): SandboxSession {
  const encodePath = (value: string): string => {
    let binary = '';
    for (const byte of new TextEncoder().encode(value)) {
      binary += String.fromCharCode(byte);
    }
    return btoa(binary);
  };
  const decodeShellArg = (value: string): string =>
    value.slice(1, -1).replaceAll("'\\''", "'");

  const run: SandboxSession['run'] = async ({ command }) => {
    const records: string[] = [];
    let rootIndex = 0;
    for (const match of command.matchAll(
      /^resolve ('(?:[^']|'\\'')*') \|\| exit 3$/gm,
    )) {
      const tag = rootIndex === 0 ? 'W' : 'H';
      rootIndex += 1;
      records.push(`${tag} ${encodePath(decodeShellArg(match[1]))}`);
    }
    for (const match of command.matchAll(
      /^if resolve ('(?:[^']|'\\'')*'); then printf "T (\d+) /gm,
    )) {
      records.push(`T ${match[2]} ${encodePath(decodeShellArg(match[1]))}`);
    }
    records.push('E');
    return { exitCode: 0, stdout: `${records.join('\n')}\n`, stderr: '' };
  };

  return {
    description: 'canonical mock sandbox',
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile: async () => null,
    writeFile: async () => {},
    writeBinaryFile: async () => {},
    writeTextFile: async () => {},
    stat: async () => null,
    listDirectory: async () => null,
    deleteFile: async () => false,
    spawn: async () => ({
      stdout: new ReadableStream<Uint8Array>(),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      wait: async () => ({ exitCode: 0 }),
      kill: async () => {},
    }),
    run,
  };
}

describe('file path rule matching', () => {
  const getHomeDir = async () => '/home/user';
  const getSandboxSession = async () => createCanonicalSandboxSession();

  /**
   * The canonical-evaluation modes to check each case in: lexical only, and
   * lexical plus canonical, which must agree.
   */
  const evaluationModes: Array<typeof getSandboxSession | undefined> = [
    undefined,
    getSandboxSession,
  ];

  const recursivePolicy = validateBuiltinToolApprovalPolicy({
    policy: {
      status: 'approved',
      overrides: {
        fileEdits: {
          status: 'approved',
          rules: [
            { path: '$WORKDIR/protected/**', status: 'user-approval' },
            { path: '$WORKDIR/**/AGENTS.md', status: 'denied' },
          ],
        },
        fileReads: {
          status: 'approved',
          rules: [{ path: '$WORKDIR/protected/**', status: 'user-approval' }],
        },
      },
    },
  });

  test('applies recursive rules to file and directory names with line terminators', async () => {
    const workDir = '/workspace/project';
    for (const terminator of ['\n', '\r', '\u2028']) {
      for (const sandboxMode of evaluationModes) {
        const evaluate = (canonicalTool: {
          kind: 'readFile' | 'editFile';
          filePath: string;
        }) =>
          evaluateBuiltinToolApprovalPolicy({
            policy: recursivePolicy,
            canonicalTool,
            getWorkDir: async () => workDir,
            getHomeDir,
            getSandboxSession: sandboxMode,
          });

        for (const filePath of [
          `${workDir}/protected/a${terminator}b`,
          `${workDir}/protected/a${terminator}b/c.ts`,
        ]) {
          await expect(
            evaluate({ kind: 'editFile', filePath }),
          ).resolves.toEqual({ type: 'user-approval' });
          await expect(
            evaluate({ kind: 'readFile', filePath }),
          ).resolves.toEqual({ type: 'user-approval' });
        }

        await expect(
          evaluate({
            kind: 'editFile',
            filePath: `${workDir}/a${terminator}b/AGENTS.md`,
          }),
        ).resolves.toEqual({ type: 'denied' });

        await expect(
          evaluate({
            kind: 'editFile',
            filePath: `${workDir}/src/a${terminator}b.ts`,
          }),
        ).resolves.toEqual({ type: 'approved' });
      }
    }
  });

  const workDirPolicy = validateBuiltinToolApprovalPolicy({
    policy: {
      status: 'approved',
      overrides: {
        fileEdits: {
          status: 'approved',
          rules: [{ path: '$WORKDIR/protected/**', status: 'denied' }],
        },
      },
    },
  });

  const homeDirPolicy = validateBuiltinToolApprovalPolicy({
    policy: {
      status: 'approved',
      overrides: {
        fileReads: {
          status: 'approved',
          rules: [{ path: '$HOME/.ssh/**', status: 'denied' }],
        },
      },
    },
  });

  test('keeps workDir and homeDir roots with glob syntax literal', async () => {
    for (const root of ['[app]', '*', '?']) {
      for (const sandboxMode of evaluationModes) {
        const workDir = `/workspace/${root}`;
        const evaluateEdit = (filePath: string) =>
          evaluateBuiltinToolApprovalPolicy({
            policy: workDirPolicy,
            canonicalTool: { kind: 'editFile', filePath },
            getWorkDir: async () => workDir,
            getHomeDir,
            getSandboxSession: sandboxMode,
          });
        await expect(
          evaluateEdit(`${workDir}/protected/x.ts`),
        ).resolves.toEqual({ type: 'denied' });
        await expect(
          evaluateEdit('/workspace/sibling/protected/x.ts'),
        ).resolves.toEqual({ type: 'approved' });

        const homeDir = `/home/${root}`;
        const evaluateRead = (filePath: string) =>
          evaluateBuiltinToolApprovalPolicy({
            policy: homeDirPolicy,
            canonicalTool: { kind: 'readFile', filePath },
            getWorkDir: async () => '/workspace/project',
            getHomeDir: async () => homeDir,
            getSandboxSession: sandboxMode,
          });
        await expect(evaluateRead(`${homeDir}/.ssh/id_rsa`)).resolves.toEqual({
          type: 'denied',
        });
        await expect(
          evaluateRead('/home/sibling/.ssh/id_rsa'),
        ).resolves.toEqual({ type: 'approved' });
      }
    }
  });

  test('fails closed when $HOME rules are configured and homeDir cannot be resolved', async () => {
    const denyHomePolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'approved',
        overrides: {
          fileReads: {
            status: 'approved',
            rules: [{ path: '$HOME/.ssh/**', status: 'denied' }],
          },
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$HOME/.config/**', status: 'user-approval' }],
          },
        },
      },
    });

    const failingHomeResolvers: Array<() => Promise<string | undefined>> = [
      async () => undefined,
      async () => {
        throw new Error('HOME resolution failed');
      },
      async () => '',
      async () => 'relative/home',
    ];

    for (const failingGetHomeDir of failingHomeResolvers) {
      for (const sandboxMode of evaluationModes) {
        await expect(
          evaluateBuiltinToolApprovalPolicy({
            policy: denyHomePolicy,
            canonicalTool: {
              kind: 'readFile',
              filePath: '/home/user/.ssh/id_rsa',
            },
            getWorkDir: async () => '/workspace/project',
            getHomeDir: failingGetHomeDir,
            getSandboxSession: sandboxMode,
          }),
        ).resolves.toEqual({ type: 'denied' });

        await expect(
          evaluateBuiltinToolApprovalPolicy({
            policy: denyHomePolicy,
            canonicalTool: { kind: 'readFile', filePath: 'src/app.ts' },
            getWorkDir: async () => '/workspace/project',
            getHomeDir: failingGetHomeDir,
            getSandboxSession: sandboxMode,
          }),
        ).resolves.toEqual({ type: 'denied' });

        await expect(
          evaluateBuiltinToolApprovalPolicy({
            policy: denyHomePolicy,
            canonicalTool: {
              kind: 'editFile',
              filePath: '/home/user/.config/app.json',
            },
            getWorkDir: async () => '/workspace/project',
            getHomeDir: failingGetHomeDir,
            getSandboxSession: sandboxMode,
          }),
        ).resolves.toEqual({ type: 'user-approval' });
      }
    }

    const permissiveHomePolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'user-approval',
        overrides: {
          fileReads: {
            status: 'user-approval',
            rules: [{ path: '$HOME/safe/**', status: 'approved' }],
          },
        },
      },
    });

    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: permissiveHomePolicy,
        canonicalTool: {
          kind: 'readFile',
          filePath: '/home/user/safe/readme.md',
        },
        getWorkDir: async () => '/workspace/project',
        getHomeDir: async () => undefined,
      }),
    ).resolves.toEqual({ type: 'user-approval' });

    const tildeTargetWithoutHomeRulePolicy = validateBuiltinToolApprovalPolicy({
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

    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: tildeTargetWithoutHomeRulePolicy,
        canonicalTool: { kind: 'readFile', filePath: '~/.env' },
        getWorkDir: async () => '/workspace/project',
        getHomeDir: async () => {
          throw new Error('HOME resolution failed');
        },
      }),
    ).resolves.toEqual({ type: 'denied' });

    const unusedHomeDir = vi.fn(async () => '/home/user');
    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: tildeTargetWithoutHomeRulePolicy,
        canonicalTool: { kind: 'readFile', filePath: 'src/index.ts' },
        getWorkDir: async () => '/workspace/project',
        getHomeDir: unusedHomeDir,
      }),
    ).resolves.toEqual({ type: 'approved' });
    expect(unusedHomeDir).not.toHaveBeenCalled();
  });

  test('fails closed for bashCommands with approved default when restrictive rules exist', async () => {
    const bashPolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'approved',
        overrides: {
          bashCommands: {
            status: 'approved',
            rules: [{ prefix: ['rm'], status: 'denied' }],
          },
        },
      },
    });

    const evaluateShell = (command: string) =>
      evaluateBuiltinToolApprovalPolicy({
        policy: bashPolicy,
        canonicalTool: { kind: 'shell', command },
        getWorkDir: async () => '/workspace/project',
        getHomeDir,
      });

    await expect(evaluateShell('ls -la')).resolves.toEqual({
      type: 'approved',
    });
    for (const command of [
      'rm -rf target',
      'rm -rf target > /dev/null',
      'if rm -rf target; then true; fi',
      'command rm -rf target',
      'eval "rm -rf target"',
      'exec rm -rf target',
      'time rm -rf target',
      '! rm -rf target',
      'source ./script.sh',
      '. ./script.sh',
    ]) {
      await expect(evaluateShell(command)).resolves.toEqual({
        type: 'denied',
      });
    }
  });

  test('scopes legacy permissionMode allow-reads and allow-edits to $WORKDIR/**', async () => {
    const allowReads = resolveBuiltinToolApprovalPolicy({
      permissionMode: 'allow-reads',
    });
    const allowEdits = resolveBuiltinToolApprovalPolicy({
      permissionMode: 'allow-edits',
    });

    const getWorkDir = async () => '/workspace/project';
    const getHomeDir = async () => '/home/user';

    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: allowReads,
        canonicalTool: { kind: 'readFile', filePath: 'src/index.ts' },
        getWorkDir,
        getHomeDir,
      }),
    ).resolves.toEqual({ type: 'approved' });
    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: allowReads,
        canonicalTool: { kind: 'readFile', filePath: '/etc/passwd' },
        getWorkDir,
        getHomeDir,
      }),
    ).resolves.toEqual({ type: 'user-approval' });

    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: allowEdits,
        canonicalTool: { kind: 'editFile', filePath: 'src/index.ts' },
        getWorkDir,
        getHomeDir,
      }),
    ).resolves.toEqual({ type: 'approved' });
    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: allowEdits,
        canonicalTool: { kind: 'editFile', filePath: '/etc/hosts' },
        getWorkDir,
        getHomeDir,
      }),
    ).resolves.toEqual({ type: 'user-approval' });
    await expect(
      evaluateBuiltinToolApprovalPolicy({
        policy: allowEdits,
        canonicalTool: { kind: 'editFile', filePath: 'AGENTS.md' },
        getWorkDir,
        getHomeDir,
      }),
    ).resolves.toEqual({ type: 'user-approval' });
  });
});

describe('allowsUngatedBuiltinTools', () => {
  test('returns true for default undefined policy and approve-all policies', () => {
    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({ policy: undefined }),
      }),
    ).toBe(true);

    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({
          policy: { status: 'approved' },
        }),
      }),
    ).toBe(true);

    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({
          policy: {
            status: 'approved',
            overrides: {
              bashCommands: {
                status: 'approved',
                rules: [{ prefix: ['git'], status: 'approved' }],
              },
              fileReads: {
                status: 'approved',
                rules: [{ path: '$WORKDIR/**', status: 'approved' }],
              },
            },
          },
        }),
      }),
    ).toBe(true);
  });

  test('returns false when default status, override status, or any rule is restrictive', () => {
    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({
          policy: { status: 'user-approval' },
        }),
      }),
    ).toBe(false);

    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({
          policy: { status: 'denied' },
        }),
      }),
    ).toBe(false);

    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({
          policy: {
            status: 'approved',
            overrides: {
              fileEdits: { status: 'user-approval' },
            },
          },
        }),
      }),
    ).toBe(false);

    expect(
      allowsUngatedBuiltinTools({
        policy: validateBuiltinToolApprovalPolicy({
          policy: {
            status: 'approved',
            overrides: {
              bashCommands: {
                status: 'approved',
                rules: [{ prefix: ['rm'], status: 'denied' }],
              },
            },
          },
        }),
      }),
    ).toBe(false);
  });

  describe('Windows sandbox paths', () => {
    const allowReadsPolicy = resolveBuiltinToolApprovalPolicy({
      permissionMode: 'allow-reads',
    });
    const allowEditsPolicy = resolveBuiltinToolApprovalPolicy({
      permissionMode: 'allow-edits',
    });

    test.each([
      { target: 'D:\\Work\\notes.md', expected: 'approved' },
      { target: 'd:\\Work\\notes.md', expected: 'approved' },
      { target: 'd:/Work/notes.md', expected: 'approved' },
      { target: 'notes.md', expected: 'approved' },
      { target: 'nested\\new.txt', expected: 'approved' },
      { target: 'D:\\Other\\notes.md', expected: 'user-approval' },
      { target: 'D:\\work-evil\\notes.md', expected: 'user-approval' },
      { target: 'C:\\Work\\notes.md', expected: 'user-approval' },
      { target: 'D:notes.md', expected: 'user-approval' },
      { target: '\\Work\\notes.md', expected: 'user-approval' },
      { target: '/Work/notes.md', expected: 'user-approval' },
      { target: '\\\\server\\share\\notes.md', expected: 'user-approval' },
      { target: '~\\notes.md', expected: 'user-approval' },
      { target: '~/notes.md', expected: 'user-approval' },
    ])(
      'evaluates native Windows path $target as $expected',
      async ({ target, expected }) => {
        const result = await evaluateBuiltinToolApprovalPolicy({
          policy: allowReadsPolicy,
          canonicalTool: { kind: 'readFile', filePath: target },
          getWorkDir: async () => 'D:\\Work',
          getHomeDir: async () => undefined,
        });
        expect(result.type).toBe(expected);
      },
    );

    test('enforces slash-rooted protected-file rules on native Windows paths (lexical and canonical)', async () => {
      const b64 = (value: string) => Buffer.from(value).toString('base64');
      const createWinSandbox = (target: string): SandboxSession =>
        ({
          run: vi.fn(async () => ({
            exitCode: 0,
            stdout: [`W ${b64('D:\\Work')}`, `T 0 ${b64(target)}`, 'E'].join(
              '\n',
            ),
            stderr: '',
          })),
        }) as never;

      for (const protectedTarget of [
        'D:\\Work\\AGENTS.md',
        'D:\\Work\\.agents\\rules.md',
        'D:\\Work\\AGENTS.md::$DATA',
        'D:\\Work\\AGENTS.md:stream',
        'D:\\Work\\AGENTS.md.',
        'D:\\Work\\AGENTS.md ',
      ]) {
        const result = await evaluateBuiltinToolApprovalPolicy({
          policy: allowEditsPolicy,
          canonicalTool: { kind: 'editFile', filePath: protectedTarget },
          getWorkDir: async () => 'D:\\Work',
          getHomeDir: async () => 'C:\\Users\\Alice',
          getSandboxSession: async () => createWinSandbox(protectedTarget),
        });
        expect(result.type).toBe('user-approval');
      }

      const normalTarget = 'D:\\Work\\src\\app.ts';
      const allowed = await evaluateBuiltinToolApprovalPolicy({
        policy: allowEditsPolicy,
        canonicalTool: { kind: 'editFile', filePath: normalTarget },
        getWorkDir: async () => 'D:\\Work',
        getHomeDir: async () => 'C:\\Users\\Alice',
        getSandboxSession: async () => createWinSandbox(normalTarget),
      });
      expect(allowed.type).toBe('approved');
    });

    test('rejects backslash home-relative paths on Windows so deny rules cannot be bypassed', async () => {
      const policy = validateBuiltinToolApprovalPolicy({
        policy: {
          status: 'user-approval',
          overrides: {
            fileReads: {
              status: 'approved',
              rules: [{ path: '$WORKDIR/protected.txt', status: 'denied' }],
            },
          },
        },
      });

      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: {
            kind: 'readFile',
            filePath: '~\\..\\protected.txt',
          },
          getWorkDir: async () => 'D:\\Work',
          getHomeDir: async () => 'C:\\Users\\Alice',
        }),
      ).toEqual({ type: 'denied' });
    });

    test('evaluates $HOME rules on native Windows sandboxes for ~/ paths', async () => {
      const policy = validateBuiltinToolApprovalPolicy({
        policy: {
          status: 'user-approval',
          overrides: {
            fileReads: {
              status: 'user-approval',
              rules: [{ path: '$HOME/**', status: 'approved' }],
            },
          },
        },
      });

      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: {
            kind: 'readFile',
            filePath: '~/docs/guide.md',
          },
          getWorkDir: async () => 'D:\\Work',
          getHomeDir: async () => 'C:\\Users\\Alice',
        }),
      ).toEqual({ type: 'approved' });

      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: {
            kind: 'readFile',
            filePath: '~//docs/guide.md',
          },
          getWorkDir: async () => 'D:\\Work',
          getHomeDir: async () => 'C:\\Users\\Alice',
        }),
      ).toEqual({ type: 'approved' });

      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: {
            kind: 'readFile',
            filePath: '~//docs/guide.md',
          },
          getWorkDir: async () => '/workspace',
          getHomeDir: async () => '/home/alice',
        }),
      ).toEqual({ type: 'approved' });

      expect(
        await evaluateBuiltinToolApprovalPolicy({
          policy,
          canonicalTool: {
            kind: 'readFile',
            filePath: '~/docs/guide.md',
          },
          getWorkDir: async () => 'D:/Work',
          getHomeDir: async () => '/c/Users/alice',
        }),
      ).toEqual({ type: 'approved' });
    });

    test('rejects backslash paths on POSIX sandboxes including single-letter roots like /w/session', async () => {
      for (const workDir of ['/workspace', '/w/session']) {
        expect(
          await evaluateBuiltinToolApprovalPolicy({
            policy: allowReadsPolicy,
            canonicalTool: {
              kind: 'readFile',
              filePath: 'p\\q/../../sibling/file.txt',
            },
            getWorkDir: async () => workDir,
            getHomeDir: async () => '/home/alice',
          }),
        ).toEqual({ type: 'user-approval' });
      }
    });
  });
});
