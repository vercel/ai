import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { resolveSandboxHomeDir } from './sandbox-home-dir';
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

describe('resolveSandboxHomeDir', () => {
  it('returns an absolute HOME directory from a bounded command', async () => {
    const { sandbox, run } = makeSandbox({
      exitCode: 0,
      stdout: '/home/vercel-sandbox\n',
      stderr: '',
    });
    await expect(resolveSandboxHomeDir({ sandbox })).resolves.toBe(
      '/home/vercel-sandbox',
    );
    expect(run).toHaveBeenCalledWith({
      command: 'printf "%s" "$HOME"',
      maxOutputLength: MAX_PATH_OUTPUT_LENGTH,
      abortSignal: undefined,
    });
  });

  it('keeps the HOME output limit within a single path length', () => {
    // POSIX PATH_MAX is 4096 bytes.
    expect(MAX_PATH_OUTPUT_LENGTH).toBeLessThanOrEqual(4096);
  });

  it('rejects non-absolute output', async () => {
    const { sandbox } = makeSandbox({
      exitCode: 0,
      stdout: 'home/user',
      stderr: '',
    });
    await expect(resolveSandboxHomeDir({ sandbox })).rejects.toThrow(
      'Unable to resolve sandbox HOME directory',
    );
  });

  it('rejects truncated output instead of using the prefix as a path', async () => {
    const { sandbox } = makeSandbox({
      exitCode: 0,
      stdout: '/home/vercel-sa',
      stdoutLength: 5_000_000,
      stderr: '',
    });
    await expect(resolveSandboxHomeDir({ sandbox })).rejects.toThrow(
      /output exceeded 4096 characters/,
    );
  });
});
