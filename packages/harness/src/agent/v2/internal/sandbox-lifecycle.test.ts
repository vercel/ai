import type {
  Experimental_SandboxRunOptions as SandboxRunOptions,
  Experimental_SandboxWorkspace as SandboxWorkspace,
  Experimental_SandboxWriteFilesOptions as SandboxWriteFilesOptions,
} from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  createMockSandbox,
  createMockWorkspace,
} from '../../../test/mock-sandbox';
import { runSandboxOnBootstrap } from './sandbox-lifecycle';

function createTestSandbox(options?: {
  homeDir?: string;
  pwd?: string;
  initialFiles?: Record<string, string>;
}) {
  const files = new Map<string, string>(
    Object.entries(options?.initialFiles ?? {}),
  );
  const run = vi.fn(async ({ command, env }: SandboxRunOptions) => {
    if (command === 'printf %s "$HOME"') {
      return { exitCode: 0, stdout: options?.homeDir ?? '/home/u', stderr: '' };
    }
    if (command === 'pwd') {
      return {
        exitCode: 0,
        stdout: `${options?.pwd ?? '/workspace'}\n`,
        stderr: '',
      };
    }
    if (command === 'test -e "$SANDBOX_PATH"') {
      const target = env?.SANDBOX_PATH ?? '';
      return { exitCode: files.has(target) ? 0 : 1, stdout: '', stderr: '' };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const writeFiles = vi.fn(
    async ({ files: entries }: SandboxWriteFilesOptions) => {
      for (const file of entries) {
        files.set(
          file.path,
          typeof file.content === 'string' ? file.content : '',
        );
      }
    },
  );
  const readTextFile = vi.fn(async ({ path }: { path: string }) => {
    return files.get(path) ?? null;
  });

  const sandbox = createMockSandbox({
    workspace: createMockWorkspace({
      run,
      overrides: {
        writeFiles,
        readTextFile,
      },
    }),
  });

  return { sandbox, files, run, writeFiles, readTextFile };
}

describe('runSandboxOnBootstrap', () => {
  test('runs onBootstrap with a scoped sandbox workspace and skips subsequent runs for the same bootstrapHash', async () => {
    const { sandbox, writeFiles, readTextFile, run } = createTestSandbox();
    const onBootstrap = vi.fn(
      async ({
        workspace,
        workDir,
      }: {
        workspace: SandboxWorkspace;
        workDir: string;
      }) => {
        expect(workDir).toBe('/workspace/app');
        await workspace.writeFiles({
          files: [{ path: 'BOOT.txt', content: 'ready' }],
        });
        await workspace.run({ command: 'echo ok' });
      },
    );

    await runSandboxOnBootstrap({
      sandbox,
      workDir: 'app',
      bootstrapHash: 'hash-v1',
      onBootstrap,
    });
    await runSandboxOnBootstrap({
      sandbox,
      workDir: 'app',
      bootstrapHash: 'hash-v1',
      onBootstrap,
    });

    expect(onBootstrap).toHaveBeenCalledTimes(1);
    const existenceChecks = run.mock.calls.filter(
      ([call]) => call.command === 'test -e "$SANDBOX_PATH"',
    );
    expect(existenceChecks).toHaveLength(3);
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeFiles).toHaveBeenCalledWith({
      files: [{ path: '/workspace/app/BOOT.txt', content: 'ready' }],
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'echo ok',
        workingDirectory: '/workspace/app',
      }),
    );
  });

  test('uses defaultWorkingDirectory when workDir is omitted', async () => {
    const { sandbox } = createTestSandbox({ pwd: '/root/default' });
    let seenWorkDir: string | undefined;

    await runSandboxOnBootstrap({
      sandbox,
      bootstrapHash: 'hash-v2',
      onBootstrap: async ({ workDir }) => {
        seenWorkDir = workDir;
      },
    });

    expect(seenWorkDir).toBe('/root/default');
  });

  test('runs onBootstrap only once when invoked concurrently for the same sandbox and hash', async () => {
    const { sandbox } = createTestSandbox();
    let resolveBootstrap!: () => void;
    const bootstrapStarted = new Promise<void>(resolve => {
      resolveBootstrap = resolve;
    });
    const onBootstrap = vi.fn(async () => {
      resolveBootstrap();
      await new Promise(resolve => setTimeout(resolve, 10));
    });

    const first = runSandboxOnBootstrap({
      sandbox,
      bootstrapHash: 'hash-concurrent',
      onBootstrap,
    });
    await bootstrapStarted;
    const second = runSandboxOnBootstrap({
      sandbox,
      bootstrapHash: 'hash-concurrent',
      onBootstrap,
    });

    await Promise.all([first, second]);
    expect(onBootstrap).toHaveBeenCalledTimes(1);
  });
});
