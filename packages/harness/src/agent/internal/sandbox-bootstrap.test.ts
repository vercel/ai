import type {
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import type { HarnessV1Bootstrap } from '../../v1';
import {
  createMockProcess,
  createMockWorkspace,
} from '../../test/mock-sandbox';
import { hashHarnessBootstrap } from './bootstrap-recipe';
import {
  normalizeSandboxWorkDir,
  resolveSessionWorkDir,
  runSandboxBootstrap,
  validateSandboxBootstrapSettings,
} from './sandbox-bootstrap';

const recipe: HarnessV1Bootstrap = {
  harnessId: 'demo',
  bootstrapDir: '.harness-bootstrap/demo',
  files: [{ path: '.harness-bootstrap/demo/a.txt', content: 'one' }],
  commands: [{ command: 'echo ok' }],
};

function makeWorkspace(): {
  workspace: SandboxWorkspace;
  spawn: ReturnType<typeof vi.fn>;
  readTextFile: ReturnType<typeof vi.fn>;
  writeFiles: ReturnType<typeof vi.fn>;
} {
  const spawn = vi.fn(async (args: SandboxSpawnOptions) => {
    if (args.command === 'test -e "$SANDBOX_PATH"') {
      return createMockProcess({ exitCode: 1, stdout: '', stderr: '' });
    }
    if (args.command === 'pwd') {
      return createMockProcess({ exitCode: 0, stdout: '/work\n', stderr: '' });
    }
    if (args.command === 'printf "%s" "$HOME"') {
      return createMockProcess({
        exitCode: 0,
        stdout: '/home/agent',
        stderr: '',
      });
    }
    return createMockProcess({ exitCode: 0, stdout: '', stderr: '' });
  });
  const readTextFile = vi.fn(async () => null);
  const writeFiles = vi.fn(async () => {});
  return {
    workspace: createMockWorkspace({
      overrides: {
        spawn: spawn as never,
        readTextFile,
        writeFiles,
      },
    }),
    spawn,
    readTextFile,
    writeFiles,
  };
}

describe('validateSandboxBootstrapSettings', () => {
  it('requires onBootstrap and bootstrapHash together', () => {
    expect(() =>
      validateSandboxBootstrapSettings({
        onBootstrap: async () => {},
      }),
    ).toThrow(/must be provided together/);

    expect(() =>
      validateSandboxBootstrapSettings({
        bootstrapHash: 'hash',
      }),
    ).toThrow(/must be provided together/);
  });

  it('rejects invalid workDir values', () => {
    for (const value of [
      '',
      './',
      'repo/..',
      '/repo',
      '../repo',
      'repo/../../x',
      'a\\b',
    ]) {
      expect(() =>
        validateSandboxBootstrapSettings({
          workDir: value,
        }),
      ).toThrow(/workDir/);
    }
  });

  it('normalizes workDir values that stay inside the default cwd', () => {
    expect(normalizeSandboxWorkDir('repo/../ai-sdk')).toBe('ai-sdk');
    expect(normalizeSandboxWorkDir('./ai-sdk')).toBe('ai-sdk');
    expect(normalizeSandboxWorkDir('.')).toBe('.');
  });
});

describe('resolveSessionWorkDir', () => {
  it('uses the session-scoped default path when workDir is absent', () => {
    expect(
      resolveSessionWorkDir({
        defaultWorkingDirectory: '/work',
        harnessId: 'mock',
        sessionId: 's1',
      }),
    ).toBe('/work/mock-s1');
  });

  it('keeps caller-controlled IDs within the default working directory', () => {
    expect(
      resolveSessionWorkDir({
        defaultWorkingDirectory: '/work',
        harnessId: 'mock',
        sessionId: '../../../../project',
      }),
    ).toBe('/work/mock-..%2F..%2F..%2F..%2Fproject');
    expect(
      resolveSessionWorkDir({
        defaultWorkingDirectory: '/work',
        harnessId: '../mock',
        sessionId: 's1',
      }),
    ).toBe('/work/..%2Fmock-s1');
  });

  it('uses the stable workDir when provided', () => {
    expect(
      resolveSessionWorkDir({
        defaultWorkingDirectory: '/work',
        harnessId: 'mock',
        sessionId: 's1',
        workDir: 'ai-sdk',
      }),
    ).toBe('/work/ai-sdk');
  });

  it('uses the sandbox default working directory for workDir dot', () => {
    expect(
      resolveSessionWorkDir({
        defaultWorkingDirectory: '/work',
        harnessId: 'mock',
        sessionId: 's1',
        workDir: '.',
      }),
    ).toBe('/work');
  });
});

describe('runSandboxBootstrap', () => {
  it('runs built-in bootstrap before caller bootstrap', async () => {
    const { workspace, spawn, readTextFile, writeFiles } = makeWorkspace();
    const onSandboxBootstrap = vi.fn(async () => {});
    const recipeIdentity = await hashHarnessBootstrap(recipe);

    await runSandboxBootstrap({
      workspace,
      recipe,
      recipeIdentity,
      workDir: 'ai-sdk',
      onBootstrap: onSandboxBootstrap,
    });

    expect(onSandboxBootstrap).toHaveBeenCalledWith({
      workspace,
      workDir: '/work/ai-sdk',
      abortSignal: undefined,
    });
    expect(spawn.mock.calls.map(([args]) => args.command)).toEqual([
      'printf "%s" "$HOME"',
      'test -e "$SANDBOX_PATH"',
      'mkdir -p "$BOOTSTRAP_DIR"',
      'echo ok',
      'pwd',
      'mkdir -p "$WORK_DIR"',
    ]);
    expect(spawn.mock.calls[1]?.[0]).toMatchObject({
      env: {
        SANDBOX_PATH: expect.stringMatching(
          /^\/home\/agent\/\.ai-sdk-harness\/\.harness-bootstrap\/demo\/\.bootstrap-[0-9a-f]{16}\.ok$/,
        ),
      },
      stdin: 'ignore',
    });
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeFiles).toHaveBeenCalledWith({
      files: [
        {
          path: '/home/agent/.ai-sdk-harness/.harness-bootstrap/demo/a.txt',
          content: 'one',
        },
      ],
      abortSignal: undefined,
    });
    expect(spawn.mock.invocationCallOrder[3]).toBeLessThan(
      onSandboxBootstrap.mock.invocationCallOrder[0],
    );
  });

  it('uses the default cwd for caller bootstrap when workDir is absent', async () => {
    const { workspace } = makeWorkspace();
    const onSandboxBootstrap = vi.fn(async () => {});

    await runSandboxBootstrap({
      workspace,
      onBootstrap: onSandboxBootstrap,
    });

    expect(onSandboxBootstrap).toHaveBeenCalledWith({
      workspace,
      workDir: '/work',
      abortSignal: undefined,
    });
  });

  it('uses the sandbox default working directory for caller bootstrap when workDir is dot', async () => {
    const { workspace, spawn } = makeWorkspace();
    const onSandboxBootstrap = vi.fn(async () => {});

    await runSandboxBootstrap({
      workspace,
      workDir: '.',
      onBootstrap: onSandboxBootstrap,
    });

    expect(spawn).toHaveBeenCalledWith({
      command: 'mkdir -p "$WORK_DIR"',
      env: { WORK_DIR: '/work' },
      abortSignal: undefined,
      stdin: 'ignore',
    });
    expect(onSandboxBootstrap).toHaveBeenCalledWith({
      workspace,
      workDir: '/work',
      abortSignal: undefined,
    });
  });
});
