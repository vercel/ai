import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import { runSandboxOnBootstrap } from './sandbox-lifecycle';

function createMockSandbox(options?: {
  homeDir?: string;
  pwd?: string;
  initialFiles?: Record<string, string>;
}) {
  const files = new Map<string, string>(
    Object.entries(options?.initialFiles ?? {}),
  );
  const run = vi.fn(async ({ command }: { command: string }) => {
    if (command === 'printf %s "$HOME"' || command === 'printf "%s" "$HOME"') {
      return { exitCode: 0, stdout: options?.homeDir ?? '/home/u', stderr: '' };
    }
    if (command === 'pwd') {
      return {
        exitCode: 0,
        stdout: `${options?.pwd ?? '/workspace'}\n`,
        stderr: '',
      };
    }
    return { exitCode: 0, stdout: '', stderr: '' };
  });
  const writeTextFile = vi.fn(
    async ({ path, content }: { path: string; content: string }) => {
      files.set(path, content);
    },
  );
  const readTextFile = vi.fn(async ({ path }: { path: string }) => {
    return files.get(path) ?? null;
  });

  const stat = vi.fn(async ({ path }: { path: string }) => {
    const content = files.get(path);
    return content === undefined
      ? null
      : { type: 'file' as const, size: content.length };
  });

  const session: SandboxSession = {
    description: 'mock sandbox',
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile,
    writeFile: async () => {},
    writeBinaryFile: async () => {},
    writeTextFile,
    stat,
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

  return { session, files, run, writeTextFile, readTextFile, stat };
}

describe('runSandboxOnBootstrap', () => {
  test('runs onBootstrap with a scoped sandbox session and skips subsequent runs for the same bootstrapHash', async () => {
    const { session, writeTextFile, readTextFile, stat, run } =
      createMockSandbox();
    const onBootstrap = vi.fn(
      async ({
        session: scoped,
        workDir,
      }: {
        session: SandboxSession;
        workDir: string;
      }) => {
        expect(workDir).toBe('/workspace/app');
        await scoped.writeTextFile({ path: 'BOOT.txt', content: 'ready' });
        await scoped.run({ command: 'echo ok' });
      },
    );

    await runSandboxOnBootstrap({
      session,
      workDir: 'app',
      bootstrapHash: 'hash-v1',
      onBootstrap,
    });
    await runSandboxOnBootstrap({
      session,
      workDir: 'app',
      bootstrapHash: 'hash-v1',
      onBootstrap,
    });

    expect(onBootstrap).toHaveBeenCalledTimes(1);
    expect(stat).toHaveBeenCalledTimes(3);
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/app/BOOT.txt',
      content: 'ready',
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'echo ok',
        workingDirectory: '/workspace/app',
      }),
    );
  });

  test('uses defaultWorkingDirectory when workDir is omitted', async () => {
    const { session } = createMockSandbox({ pwd: '/root/default' });
    let seenWorkDir: string | undefined;

    await runSandboxOnBootstrap({
      session,
      bootstrapHash: 'hash-v2',
      onBootstrap: async ({ workDir }) => {
        seenWorkDir = workDir;
      },
    });

    expect(seenWorkDir).toBe('/root/default');
  });

  test('runs onBootstrap only once when invoked concurrently for the same sandbox and hash', async () => {
    const { session } = createMockSandbox();
    let resolveBootstrap!: () => void;
    const bootstrapStarted = new Promise<void>(resolve => {
      resolveBootstrap = resolve;
    });
    const onBootstrap = vi.fn(async () => {
      resolveBootstrap();
      await new Promise(resolve => setTimeout(resolve, 10));
    });

    const first = runSandboxOnBootstrap({
      session,
      bootstrapHash: 'hash-concurrent',
      onBootstrap,
    });
    await bootstrapStarted;
    const second = runSandboxOnBootstrap({
      session,
      bootstrapHash: 'hash-concurrent',
      onBootstrap,
    });

    await Promise.all([first, second]);
    expect(onBootstrap).toHaveBeenCalledTimes(1);
  });
});
