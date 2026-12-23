import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import {
  ROOT_SANDBOX_SESSION_SYMBOL,
  resolveSandboxHomeDir,
} from './sandbox-home-dir';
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

  it('caches resolved HOME across calls for the same session and its scoped wrappers, but isolates distinct sessions with the same id', async () => {
    const runA = vi.fn(async () => ({
      exitCode: 0,
      stdout: '/tenant-a\n',
      stderr: '',
    }));
    const runWrapper = vi.fn(async () => ({
      exitCode: 0,
      stdout: '/should-not-run\n',
      stderr: '',
    }));
    const runB = vi.fn(async () => ({
      exitCode: 0,
      stdout: '/tenant-b\n',
      stderr: '',
    }));
    const tenantA = {
      id: 'shared-id',
      run: runA,
    } as unknown as Experimental_SandboxSession;
    const scopedTenantA = Object.defineProperty(
      {
        id: 'shared-id',
        run: runWrapper,
      } as unknown as Experimental_SandboxSession,
      ROOT_SANDBOX_SESSION_SYMBOL,
      { value: tenantA },
    );
    const tenantB = {
      id: 'shared-id',
      run: runB,
    } as unknown as Experimental_SandboxSession;

    await expect(resolveSandboxHomeDir({ sandbox: tenantA })).resolves.toBe(
      '/tenant-a',
    );
    await expect(
      resolveSandboxHomeDir({ sandbox: scopedTenantA }),
    ).resolves.toBe('/tenant-a');
    await expect(resolveSandboxHomeDir({ sandbox: tenantB })).resolves.toBe(
      '/tenant-b',
    );
    expect(runA).toHaveBeenCalledTimes(1);
    expect(runWrapper).not.toHaveBeenCalled();
    expect(runB).toHaveBeenCalledTimes(1);
  });

  it('evicts failed lookups so transient failures can be retried', async () => {
    let attempts = 0;
    const run = vi.fn(async () => {
      attempts++;
      if (attempts === 1) {
        return { exitCode: 1, stdout: '', stderr: 'transient' };
      }
      return { exitCode: 0, stdout: '/home/retried', stderr: '' };
    });
    const sandbox = {
      id: 'sbx-retry-test-1',
      run,
    } as unknown as Experimental_SandboxSession;

    await expect(resolveSandboxHomeDir({ sandbox })).rejects.toThrow(
      /transient/,
    );
    await expect(resolveSandboxHomeDir({ sandbox })).resolves.toBe(
      '/home/retried',
    );
    expect(run).toHaveBeenCalledTimes(2);
  });
});
