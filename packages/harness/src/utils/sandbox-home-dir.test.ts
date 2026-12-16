import type { Experimental_SandboxRunResult } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { createMockWorkspace } from '../test/mock-sandbox';
import { resolveSandboxHomeDir } from './sandbox-home-dir';
import { MAX_PATH_OUTPUT_LENGTH } from './sandbox-output-limits';

function makeSandbox(result: Experimental_SandboxRunResult) {
  const sandbox = createMockWorkspace({ run: async () => result });
  const spawn = vi.spyOn(sandbox, 'spawn');
  return { sandbox, spawn };
}

describe('resolveSandboxHomeDir', () => {
  it('returns an absolute HOME directory from a bounded command', async () => {
    const { sandbox, spawn } = makeSandbox({
      exitCode: 0,
      stdout: '/home/vercel-sandbox\n',
      stderr: '',
    });
    await expect(resolveSandboxHomeDir({ sandbox })).resolves.toBe(
      '/home/vercel-sandbox',
    );
    expect(spawn).toHaveBeenCalledWith({
      command: 'printf "%s" "$HOME"',
      abortSignal: undefined,
      stdin: 'ignore',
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
      stdout: `/home/${'a'.repeat(MAX_PATH_OUTPUT_LENGTH + 100)}`,
      stderr: '',
    });
    await expect(resolveSandboxHomeDir({ sandbox })).rejects.toThrow(
      /output exceeded 4096 characters/,
    );
  });
});
