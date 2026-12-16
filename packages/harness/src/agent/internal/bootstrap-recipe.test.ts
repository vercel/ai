import type {
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  Experimental_SandboxWorkspace as SandboxWorkspace,
  Experimental_SandboxWriteFilesOptions as SandboxWriteFilesOptions,
} from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import type { HarnessV1Bootstrap } from '../../v1';
import {
  createMockProcess,
  createMockWorkspace,
} from '../../test/mock-sandbox';
import { MAX_DIAGNOSTIC_OUTPUT_LENGTH } from '../../utils/sandbox-output-limits';
import {
  BOOTSTRAP_SCHEMA_VERSION,
  applyBootstrapRecipe,
  bootstrapMarkerPath,
  hashHarnessBootstrap,
} from './bootstrap-recipe';

const baseRecipe: HarnessV1Bootstrap = {
  harnessId: 'demo',
  bootstrapDir: '/tmp/harness/demo',
  files: [
    { path: '/tmp/harness/demo/a.txt', content: 'one' },
    { path: '/tmp/harness/demo/b.txt', content: 'two' },
  ],
  commands: [{ command: 'echo first' }, { command: 'echo second' }],
};
const stateDirectory = '/work';

describe('hashHarnessBootstrap', () => {
  it('produces a deterministic 16-char hex id for the same recipe', async () => {
    const a = await hashHarnessBootstrap(baseRecipe);
    const b = await hashHarnessBootstrap(baseRecipe);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is unaffected by file ordering in the recipe', async () => {
    const reordered: HarnessV1Bootstrap = {
      ...baseRecipe,
      files: [...baseRecipe.files].reverse(),
    };
    expect(await hashHarnessBootstrap(baseRecipe)).toBe(
      await hashHarnessBootstrap(reordered),
    );
  });

  it('changes when a file content changes', async () => {
    const altered: HarnessV1Bootstrap = {
      ...baseRecipe,
      files: [
        { path: '/tmp/harness/demo/a.txt', content: 'one!' },
        baseRecipe.files[1],
      ],
    };
    expect(await hashHarnessBootstrap(altered)).not.toBe(
      await hashHarnessBootstrap(baseRecipe),
    );
  });

  it('changes when a command changes', async () => {
    const altered: HarnessV1Bootstrap = {
      ...baseRecipe,
      commands: [{ command: 'echo different' }],
    };
    expect(await hashHarnessBootstrap(altered)).not.toBe(
      await hashHarnessBootstrap(baseRecipe),
    );
  });

  it('changes when harnessId changes', async () => {
    const altered: HarnessV1Bootstrap = { ...baseRecipe, harnessId: 'other' };
    expect(await hashHarnessBootstrap(altered)).not.toBe(
      await hashHarnessBootstrap(baseRecipe),
    );
  });

  it('changes when bootstrapDir changes', async () => {
    const altered: HarnessV1Bootstrap = {
      ...baseRecipe,
      bootstrapDir: '/tmp/other',
    };
    expect(await hashHarnessBootstrap(altered)).not.toBe(
      await hashHarnessBootstrap(baseRecipe),
    );
  });

  it('includes the harness state directory in the recipe identity', async () => {
    expect(await hashHarnessBootstrap(baseRecipe)).toMatchInlineSnapshot(
      '"2b1b95adf78b2953"',
    );
  });
});

describe('bootstrapMarkerPath', () => {
  it('embeds the identity in the filename under bootstrapDir', () => {
    expect(
      bootstrapMarkerPath({
        recipe: baseRecipe,
        identity: 'abc1234567890def',
        stateDirectory,
      }),
    ).toBe('/tmp/harness/demo/.bootstrap-abc1234567890def.ok');
  });

  it('resolves a relative bootstrapDir against the state directory', () => {
    expect(
      bootstrapMarkerPath({
        recipe: {
          ...baseRecipe,
          bootstrapDir: '.harness-bootstrap/demo',
        },
        identity: 'abc1234567890def',
        stateDirectory,
      }),
    ).toBe('/work/.harness-bootstrap/demo/.bootstrap-abc1234567890def.ok');
  });
});

describe('applyBootstrapRecipe', () => {
  const identity = 'idtest1234567890';

  function makeMockWorkspace(opts?: {
    markerExists?: boolean;
    markerCheckExitCode?: number;
    directoryExitCode?: number;
    commandExitCode?: number;
    runFailureMessage?: string;
    truncatedOutput?: boolean;
  }): {
    workspace: SandboxWorkspace;
    readTextFile: ReturnType<typeof vi.fn>;
    writeFiles: ReturnType<typeof vi.fn>;
    spawn: ReturnType<typeof vi.fn>;
  } {
    const markerPath = bootstrapMarkerPath({
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    const readTextFile = vi.fn(async (args: { path: string }) => {
      if (args.path === markerPath && opts?.markerExists) return '';
      return null;
    });
    const writeFiles = vi.fn(async (_args: SandboxWriteFilesOptions) => {});
    const spawn = vi.fn(async (args: SandboxSpawnOptions) => {
      if (args.command === 'test -e "$SANDBOX_PATH"') {
        return createMockProcess({
          exitCode: opts?.markerCheckExitCode ?? (opts?.markerExists ? 0 : 1),
          stdout: '',
          stderr: '',
        });
      }
      const isDirectoryCreation = args.command === 'mkdir -p "$BOOTSTRAP_DIR"';
      const baseStderr = opts?.runFailureMessage ?? '';
      const stderr = opts?.truncatedOutput
        ? baseStderr + 'x'.repeat(100_000 - baseStderr.length)
        : baseStderr;
      return createMockProcess({
        exitCode: isDirectoryCreation
          ? (opts?.directoryExitCode ?? 0)
          : (opts?.commandExitCode ?? 0),
        stdout: 'ok',
        stderr,
      });
    });
    const workspace = createMockWorkspace({
      overrides: {
        readTextFile,
        writeFiles,
        spawn: spawn as never,
      },
    });
    return { workspace, readTextFile, writeFiles, spawn };
  }

  it('skips when the marker file is present', async () => {
    const markerPath = bootstrapMarkerPath({
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    const { workspace, readTextFile, writeFiles, spawn } = makeMockWorkspace({
      markerExists: true,
    });
    await applyBootstrapRecipe({
      workspace,
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith({
      command: 'test -e "$SANDBOX_PATH"',
      env: { SANDBOX_PATH: markerPath },
      abortSignal: undefined,
      stdin: 'ignore',
    });
    // The sandbox-writable marker is probed for, never read into the host.
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeFiles).not.toHaveBeenCalled();
  });

  it('does not treat a failed marker check as an existing marker', async () => {
    const { workspace, writeFiles, spawn } = makeMockWorkspace({
      markerCheckExitCode: 2,
    });
    await expect(
      applyBootstrapRecipe({
        workspace,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(/Failed to check whether sandbox path exists \(exit 2\)/);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(writeFiles).not.toHaveBeenCalled();
  });

  it('creates the bootstrap directory, writes files, runs commands there, and writes the marker', async () => {
    const { workspace, writeFiles, spawn } = makeMockWorkspace();
    await applyBootstrapRecipe({
      workspace,
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    // One batch write for the recipe files, plus one write for the marker.
    expect(writeFiles).toHaveBeenCalledTimes(2);
    expect(writeFiles).toHaveBeenNthCalledWith(1, {
      files: baseRecipe.files,
      abortSignal: undefined,
    });
    // One marker probe plus the directory creation and recipe commands.
    expect(spawn).toHaveBeenCalledTimes(baseRecipe.commands.length + 2);
    expect(spawn).toHaveBeenNthCalledWith(1, {
      command: 'test -e "$SANDBOX_PATH"',
      env: {
        SANDBOX_PATH: '/tmp/harness/demo/.bootstrap-idtest1234567890.ok',
      },
      abortSignal: undefined,
      stdin: 'ignore',
    });
    expect(spawn).toHaveBeenNthCalledWith(2, {
      command: 'mkdir -p "$BOOTSTRAP_DIR"',
      env: { BOOTSTRAP_DIR: '/tmp/harness/demo' },
      abortSignal: undefined,
      stdin: 'ignore',
    });
    expect(spawn.mock.calls.map(([args]) => args.workingDirectory)).toEqual([
      undefined,
      undefined,
      '/tmp/harness/demo',
      '/tmp/harness/demo',
    ]);
    expect(spawn.mock.invocationCallOrder[0]).toBeLessThan(
      writeFiles.mock.invocationCallOrder[0],
    );
    expect(writeFiles.mock.calls.at(-1)![0]).toEqual({
      files: [
        {
          path: bootstrapMarkerPath({
            recipe: baseRecipe,
            identity,
            stateDirectory,
          }),
          content: '',
        },
      ],
      abortSignal: undefined,
    });
  });

  it('resolves relative paths and runs commands from the bootstrap directory', async () => {
    const relativeRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '.harness-bootstrap/demo',
      files: [
        {
          path: '.harness-bootstrap/demo/file.txt',
          content: 'content',
        },
      ],
      commands: [{ command: 'echo first' }, { command: 'echo second' }],
    };
    const { workspace, readTextFile, writeFiles, spawn } = makeMockWorkspace();

    await applyBootstrapRecipe({
      workspace,
      recipe: relativeRecipe,
      identity,
      stateDirectory,
    });

    expect(readTextFile).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenNthCalledWith(1, {
      command: 'test -e "$SANDBOX_PATH"',
      env: {
        SANDBOX_PATH:
          '/work/.harness-bootstrap/demo/.bootstrap-idtest1234567890.ok',
      },
      abortSignal: undefined,
      stdin: 'ignore',
    });
    expect(
      writeFiles.mock.calls.flatMap(([args]) =>
        args.files.map((file: { path: string }) => file.path),
      ),
    ).toEqual([
      '/work/.harness-bootstrap/demo/file.txt',
      '/work/.harness-bootstrap/demo/.bootstrap-idtest1234567890.ok',
    ]);
    expect(spawn.mock.calls.map(([args]) => args.workingDirectory)).toEqual([
      undefined,
      undefined,
      '/work/.harness-bootstrap/demo',
      '/work/.harness-bootstrap/demo',
    ]);
  });

  it('throws when a command exits non-zero and skips the marker write', async () => {
    const { workspace, writeFiles, spawn } = makeMockWorkspace({
      commandExitCode: 7,
      runFailureMessage: 'boom',
    });
    await expect(
      applyBootstrapRecipe({
        workspace,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(/Bootstrap command failed.*exit 7.*boom/s);
    // One marker probe, the directory creation, and the first recipe command.
    expect(spawn).toHaveBeenCalledTimes(3);
    const writtenPaths = writeFiles.mock.calls.flatMap(([args]) =>
      args.files.map((file: { path: string }) => file.path),
    );
    expect(writtenPaths).not.toContain(
      bootstrapMarkerPath({
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    );
  });

  it('notes when a failed command output was truncated', async () => {
    const { workspace } = makeMockWorkspace({
      commandExitCode: 7,
      runFailureMessage: 'boom',
      truncatedOutput: true,
    });
    await expect(
      applyBootstrapRecipe({
        workspace,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(
      new RegExp(
        `boom.*\\n\\(output truncated at ${MAX_DIAGNOSTIC_OUTPUT_LENGTH} of 100000 characters\\)`,
      ),
    );
  });

  it('stops before writing files when bootstrap directory creation fails', async () => {
    const { workspace, writeFiles, spawn } = makeMockWorkspace({
      directoryExitCode: 9,
      runFailureMessage: 'mkdir failed',
    });

    await expect(
      applyBootstrapRecipe({
        workspace,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(
      /Failed to create bootstrap directory.*exit 9.*mkdir failed/s,
    );
    // The marker probe and the failed directory creation.
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(writeFiles).not.toHaveBeenCalled();
  });
});

describe('BOOTSTRAP_SCHEMA_VERSION', () => {
  it('is a positive integer', () => {
    expect(Number.isInteger(BOOTSTRAP_SCHEMA_VERSION)).toBe(true);
    expect(BOOTSTRAP_SCHEMA_VERSION).toBeGreaterThan(0);
  });
});
