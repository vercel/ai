import type { Experimental_SandboxRunResult } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { createMockSandbox, createMockWorkspace } from '../test/mock-sandbox';
import { resolveSandboxDefaultWorkingDirectory } from './resolve-sandbox-default-working-directory';
import { MAX_PATH_OUTPUT_LENGTH } from './sandbox-output-limits';

function makeWorkspace(result: Experimental_SandboxRunResult) {
  const workspace = createMockWorkspace({ run: async () => result });
  const spawn = vi.spyOn(workspace, 'spawn');
  return { workspace, spawn };
}

describe('resolveSandboxDefaultWorkingDirectory', () => {
  it('resolves `pwd` from a bounded command on a workspace', async () => {
    const { workspace, spawn } = makeWorkspace({
      exitCode: 0,
      stdout: '/work/repo/\n',
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandbox: workspace }),
    ).resolves.toBe('/work/repo');
    expect(spawn).toHaveBeenCalledWith({
      command: 'pwd',
      abortSignal: undefined,
      stdin: 'ignore',
    });
  });

  it('accepts an Experimental_Sandbox and delegates to its workspace', async () => {
    const { workspace, spawn } = makeWorkspace({
      exitCode: 0,
      stdout: '/work/sandbox\n',
      stderr: '',
    });
    const sandbox = createMockSandbox({ workspace });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandbox }),
    ).resolves.toBe('/work/sandbox');
    expect(spawn).toHaveBeenCalledWith({
      command: 'pwd',
      abortSignal: undefined,
      stdin: 'ignore',
    });
  });

  it('rejects truncated output instead of using the prefix as a path', async () => {
    const { workspace } = makeWorkspace({
      exitCode: 0,
      stdout: `/${'a'.repeat(MAX_PATH_OUTPUT_LENGTH + 100)}\n`,
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandbox: workspace }),
    ).rejects.toThrow(/output exceeded 4096 characters/);
  });

  it('rejects non-absolute output', async () => {
    const { workspace } = makeWorkspace({
      exitCode: 0,
      stdout: 'work\n',
      stderr: '',
    });
    await expect(
      resolveSandboxDefaultWorkingDirectory({ sandbox: workspace }),
    ).rejects.toThrow(/expected an absolute path/);
  });
});
