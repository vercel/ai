import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import {
  getSandboxCacheKey,
  linkSandboxCacheKey,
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

  it('caches resolved HOME across calls for the same session and linked wrappers without exposing the parent, while isolating distinct sessions with the same id', async () => {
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
    const scopedTenantA = {
      id: 'shared-id',
      run: runWrapper,
    } as unknown as Experimental_SandboxSession;
    linkSandboxCacheKey({ wrapper: scopedTenantA, parent: tenantA });
    const tenantB = {
      id: 'shared-id',
      run: runB,
    } as unknown as Experimental_SandboxSession;

    expect(Object.getOwnPropertySymbols(scopedTenantA)).toEqual([]);
    expect(getSandboxCacheKey(scopedTenantA)).toBe(getSandboxCacheKey(tenantA));
    expect(getSandboxCacheKey(scopedTenantA)).not.toBe(tenantA);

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

  it('accepts Windows drive-rooted HOME paths', async () => {
    const { sandbox } = makeSandbox({
      exitCode: 0,
      stdout: 'C:\\Users\\Alice\r\n',
      stderr: '',
    });
    await expect(resolveSandboxHomeDir({ sandbox })).resolves.toBe(
      'C:\\Users\\Alice',
    );
  });

  it('does not propagate one concurrent caller abort to another caller on the same sandbox', async () => {
    const run = vi.fn(
      ({ abortSignal }: { command: string; abortSignal?: AbortSignal }) =>
        new Promise<{ exitCode: number; stdout: string; stderr: string }>(
          (resolve, reject) => {
            if (abortSignal?.aborted) {
              reject(abortSignal.reason);
              return;
            }
            const timer = setTimeout(() => {
              resolve({ exitCode: 0, stdout: '/home/shared', stderr: '' });
            }, 25);
            abortSignal?.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(abortSignal.reason);
              },
              { once: true },
            );
          },
        ),
    );
    const sandbox = { run } as unknown as Experimental_SandboxSession;
    const controllerA = new AbortController();
    const controllerB = new AbortController();

    const callA = resolveSandboxHomeDir({
      sandbox,
      abortSignal: controllerA.signal,
    });
    const callB = resolveSandboxHomeDir({
      sandbox,
      abortSignal: controllerB.signal,
    });
    controllerA.abort(new Error('caller A aborted'));

    await expect(callA).rejects.toThrow('caller A aborted');
    await expect(callB).resolves.toBe('/home/shared');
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
