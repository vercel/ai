import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { resolveSandboxDefaultWorkingDirectory } from './resolve-sandbox-default-working-directory';
import { MAX_PATH_OUTPUT_LENGTH } from './sandbox-output-limits';

function makeSandbox(result: {
  exitCode: number;
  stdout: string;
  stderr: string;
  stdoutLength?: number;
}): {
  sandbox: Experimental_SandboxSession;
  run: ReturnType<typeof vi.fn>;
} {
  const run = vi.fn(async (_options: { command: string }) => result);
  return { sandbox: { run } as unknown as Experimental_SandboxSession, run };
}

describe('resolveSandboxDefaultWorkingDirectory', () => {
  it('prefers a declared default working directory without running a command', async () => {
    const { sandbox, run } = makeSandbox({
      exitCode: 0,
      stdout: '/work\n',
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({
        sandboxSession: {
          ...(sandbox as object),
          defaultWorkingDirectory: '/declared',
        } as unknown as Experimental_SandboxSession,
      }),
    ).resolves.toBe('/declared');
    expect(run).not.toHaveBeenCalled();
  });

  it('resolves `pwd` from a bounded command', async () => {
    const { sandbox, run } = makeSandbox({
      exitCode: 0,
      stdout: '/work/repo/\n',
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandboxSession: sandbox }),
    ).resolves.toBe('/work/repo');
    expect(run).toHaveBeenCalledWith({
      command: 'pwd',
      maxOutputLength: MAX_PATH_OUTPUT_LENGTH,
      abortSignal: undefined,
    });
  });

  it('rejects truncated output instead of using the prefix as a path', async () => {
    const { sandbox } = makeSandbox({
      exitCode: 0,
      stdout: '/work',
      stdoutLength: 5_000_000,
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandboxSession: sandbox }),
    ).rejects.toThrow(/output exceeded 4096 characters/);
  });

  it('rejects non-absolute output', async () => {
    const { sandbox } = makeSandbox({
      exitCode: 0,
      stdout: 'work\n',
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandboxSession: sandbox }),
    ).rejects.toThrow(/expected an absolute path/);
  });
});
