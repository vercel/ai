import type {
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  Experimental_SandboxWriteFilesOptions as SandboxWriteFilesOptions,
} from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import {
  createMockProcess,
  createMockWorkspace,
} from '../../test/mock-sandbox';
import { runSandboxBootstrap } from './sandbox-bootstrap';

function makeSpawn(files: Map<string, string>, markerCheckExitCode?: number) {
  return vi.fn(async (args: SandboxSpawnOptions) => {
    if (args.command === 'test -e "$SANDBOX_PATH"') {
      return createMockProcess({
        exitCode:
          markerCheckExitCode ??
          (files.has(args.env?.SANDBOX_PATH ?? '') ? 0 : 1),
        stdout: '',
        stderr: '',
      });
    }
    return createMockProcess({
      exitCode: 0,
      stdout:
        args.command === 'pwd'
          ? '/work\n'
          : args.command === 'printf "%s" "$HOME"'
            ? '/home/agent'
            : '',
      stderr: '',
    });
  });
}

describe('onBootstrap marker', () => {
  it('uses sandbox HOME and only the hash, writing after success', async () => {
    const files = new Map<string, string>();
    const spawn = makeSpawn(files);
    const readTextFile = vi.fn(async () => 'unused');
    const writeFiles = vi.fn(
      async ({ files: entries }: SandboxWriteFilesOptions) => {
        for (const entry of entries) {
          files.set(
            entry.path,
            typeof entry.content === 'string'
              ? entry.content
              : entry.content instanceof Uint8Array
                ? new TextDecoder().decode(entry.content)
                : '',
          );
        }
      },
    );
    const workspace = createMockWorkspace({
      overrides: {
        spawn: spawn as never,
        readTextFile,
        writeFiles,
      },
    });
    const hook = vi.fn(async () => {});
    for (const workDir of ['one', 'two']) {
      await runSandboxBootstrap({
        workspace,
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
    const probes = spawn.mock.calls.filter(
      ([args]) => args.command === 'test -e "$SANDBOX_PATH"',
    );
    expect(probes).toHaveLength(2);
    for (const [args] of probes) {
      expect(args.env?.SANDBOX_PATH).toBe(paths[0]);
      expect(args.stdin).toBe('ignore');
    }
  });

  it('does not mark failed hooks', async () => {
    const files = new Map<string, string>();
    const writeFiles = vi.fn(async () => {});
    const workspace = createMockWorkspace({
      overrides: {
        spawn: makeSpawn(files) as never,
        readTextFile: vi.fn(async () => null),
        writeFiles,
      },
    });
    await expect(
      runSandboxBootstrap({
        workspace,
        bootstrapHash: 'v1',
        onBootstrap: async () => {
          throw new Error('failed');
        },
      }),
    ).rejects.toThrow('failed');
    expect(writeFiles).not.toHaveBeenCalled();
  });

  it('does not treat a failed marker check as an existing marker', async () => {
    const files = new Map<string, string>();
    const hook = vi.fn(async () => {});
    const workspace = createMockWorkspace({
      overrides: {
        spawn: makeSpawn(files, 2) as never,
        readTextFile: vi.fn(async () => null),
        writeFiles: vi.fn(async () => {}),
      },
    });
    await expect(
      runSandboxBootstrap({
        workspace,
        bootstrapHash: 'v1',
        onBootstrap: hook,
      }),
    ).rejects.toThrow(/Failed to check whether sandbox path exists \(exit 2\)/);
    expect(hook).not.toHaveBeenCalled();
  });
});
