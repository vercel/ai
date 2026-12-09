import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { runSandboxBootstrap } from './sandbox-bootstrap';

function makeRun(files: Map<string, string>, markerCheckExitCode?: number) {
  return vi.fn(
    async (args: {
      command: string;
      env?: Record<string, string>;
      maxOutputLength?: number;
    }) => {
      if (args.command === 'test -e "$SANDBOX_PATH"') {
        return {
          exitCode:
            markerCheckExitCode ??
            (files.has(args.env?.SANDBOX_PATH ?? '') ? 0 : 1),
          stdout: '',
          stderr: '',
        };
      }
      return {
        exitCode: 0,
        stdout:
          args.command === 'pwd'
            ? '/work\n'
            : args.command === 'printf "%s" "$HOME"'
              ? '/home/agent'
              : '',
        stderr: '',
      };
    },
  );
}

describe('onBootstrap marker', () => {
  it('uses sandbox HOME and only the hash, writing after success', async () => {
    const files = new Map<string, string>();
    const run = makeRun(files);
    const readTextFile = vi.fn(async () => 'unused');
    const session = {
      run,
      readTextFile,
      writeTextFile: vi.fn(
        async ({ path, content }: { path: string; content: string }) => {
          files.set(path, content);
        },
      ),
    } as unknown as SandboxSession;
    const hook = vi.fn(async () => {});
    for (const workDir of ['one', 'two']) {
      await runSandboxBootstrap({
        session,
        workDir,
        bootstrapHash: 'v1',
        onBootstrap: hook,
      });
    }
    expect(hook).toHaveBeenCalledOnce();
    const paths = [...files.keys()];
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(
      /^\/home\/agent\/\.ai-sdk-harness\/\.on-bootstrap\/[0-9a-f]{64}\.ok$/,
    );
    // The sandbox-writable marker is probed for, never read into the host.
    expect(readTextFile).not.toHaveBeenCalled();
    const probes = run.mock.calls.filter(
      ([args]) => args.command === 'test -e "$SANDBOX_PATH"',
    );
    expect(probes).toHaveLength(2);
    for (const [args] of probes) {
      expect(args.env?.SANDBOX_PATH).toBe(paths[0]);
      expect(args.maxOutputLength).toBeGreaterThan(0);
    }
  });

  it('does not mark failed hooks', async () => {
    const files = new Map<string, string>();
    const writeTextFile = vi.fn(async () => {});
    const session = {
      run: makeRun(files),
      readTextFile: vi.fn(async () => null),
      writeTextFile,
    } as unknown as SandboxSession;
    await expect(
      runSandboxBootstrap({
        session,
        bootstrapHash: 'v1',
        onBootstrap: async () => {
          throw new Error('failed');
        },
      }),
    ).rejects.toThrow('failed');
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('does not treat a failed marker check as an existing marker', async () => {
    const files = new Map<string, string>();
    const hook = vi.fn(async () => {});
    const session = {
      run: makeRun(files, 2),
      readTextFile: vi.fn(async () => null),
      writeTextFile: vi.fn(async () => {}),
    } as unknown as SandboxSession;
    await expect(
      runSandboxBootstrap({
        session,
        bootstrapHash: 'v1',
        onBootstrap: hook,
      }),
    ).rejects.toThrow(/Failed to check whether sandbox path exists \(exit 2\)/);
    expect(hook).not.toHaveBeenCalled();
  });
});
