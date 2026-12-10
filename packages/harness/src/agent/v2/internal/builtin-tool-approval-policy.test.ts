import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  evaluateBuiltinToolApprovalPolicy,
  resolveBuiltinToolApprovalPolicy,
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
});
