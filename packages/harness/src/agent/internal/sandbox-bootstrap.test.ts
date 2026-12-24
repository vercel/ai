import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import type { HarnessV1Bootstrap } from '../../v1';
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

function makeSession(): {
  session: SandboxSession;
  run: ReturnType<typeof vi.fn>;
  readTextFile: ReturnType<typeof vi.fn>;
  writeTextFile: ReturnType<typeof vi.fn>;
} {
  const run = vi.fn(
    async (args: {
      command: string;
      workingDirectory?: string;
      env?: Record<string, string>;
    }) => {
      if (args.command === 'test -e "$SANDBOX_PATH"') {
        return { exitCode: 1, stdout: '', stderr: '' };
      }
      if (args.command === 'pwd') {
        return { exitCode: 0, stdout: '/work\n', stderr: '' };
      }
      if (args.command === 'printf "%s" "$HOME"') {
        return { exitCode: 0, stdout: '/home/agent', stderr: '' };
      }
      return { exitCode: 0, stdout: '', stderr: '' };
    },
  );
  const readTextFile = vi.fn(async () => '');
  const writeTextFile = vi.fn(async () => {});
  return {
    session: {
      description: 'mock',
      run,
      readTextFile,
      writeTextFile,
    } as unknown as SandboxSession,
    run,
    readTextFile,
    writeTextFile,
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
    const { session, run, readTextFile, writeTextFile } = makeSession();
    const onSandboxBootstrap = vi.fn(async () => {});
    const recipeIdentity = await hashHarnessBootstrap(recipe);

    await runSandboxBootstrap({
      session,
      recipe,
      recipeIdentity,
      workDir: 'ai-sdk',
      onBootstrap: onSandboxBootstrap,
    });

    expect(onSandboxBootstrap).toHaveBeenCalledWith({
      session,
      workDir: '/work/ai-sdk',
      abortSignal: undefined,
    });
    expect(run.mock.calls.map(([args]) => args.command)).toEqual([
      'printf "%s" "$HOME"',
      expect.stringContaining('echo ok'),
      'pwd',
      'mkdir -p "$WORK_DIR"',
    ]);
    expect(run.mock.calls[1]?.[0]).toMatchObject({
      env: {
        BOOTSTRAP_DIR: '/home/agent/.ai-sdk-harness/.harness-bootstrap/demo',
        BOOTSTRAP_MARKER: expect.stringMatching(
          /^\/home\/agent\/\.ai-sdk-harness\/\.harness-bootstrap\/demo\/\.bootstrap-[0-9a-f]{16}\.ok$/,
        ),
        BOOTSTRAP_FILE_PATH_0:
          '/home/agent/.ai-sdk-harness/.harness-bootstrap/demo/a.txt',
      },
      maxOutputLength: expect.any(Number),
    });
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeTextFile).not.toHaveBeenCalled();
    expect(run.mock.invocationCallOrder[1]).toBeLessThan(
      onSandboxBootstrap.mock.invocationCallOrder[0],
    );
  });

  it('uses the default cwd for caller bootstrap when workDir is absent', async () => {
    const { session } = makeSession();
    const onSandboxBootstrap = vi.fn(async () => {});

    await runSandboxBootstrap({
      session,
      onBootstrap: onSandboxBootstrap,
    });

    expect(onSandboxBootstrap).toHaveBeenCalledWith({
      session,
      workDir: '/work',
      abortSignal: undefined,
    });
  });

  it('uses the sandbox default working directory for caller bootstrap when workDir is dot', async () => {
    const { session, run } = makeSession();
    const onSandboxBootstrap = vi.fn(async () => {});

    await runSandboxBootstrap({
      session,
      workDir: '.',
      onBootstrap: onSandboxBootstrap,
    });

    expect(run).toHaveBeenCalledWith({
      command: 'mkdir -p "$WORK_DIR"',
      env: { WORK_DIR: '/work' },
      maxOutputLength: expect.any(Number),
      abortSignal: undefined,
    });
    expect(onSandboxBootstrap).toHaveBeenCalledWith({
      session,
      workDir: '/work',
      abortSignal: undefined,
    });
  });
});
