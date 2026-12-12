import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import type { HarnessV1Bootstrap } from '../../v1';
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

  function makeMockSession(opts?: {
    markerExists?: boolean;
    markerCheckExitCode?: number;
    directoryExitCode?: number;
    commandExitCode?: number;
    runFailureMessage?: string;
    truncatedOutput?: boolean;
  }): {
    session: SandboxSession;
    readTextFile: ReturnType<typeof vi.fn>;
    stat: ReturnType<typeof vi.fn>;
    writeTextFile: ReturnType<typeof vi.fn>;
    run: ReturnType<typeof vi.fn>;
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
    const stat = vi.fn(async (args: { path: string }) => {
      if (args.path === markerPath && opts?.markerExists) {
        return { type: 'file', size: 0 };
      }
      return null;
    });
    const writeTextFile = vi.fn(async (_args: { path: string }) => {});
    const run = vi.fn(
      async (args: {
        command: string;
        workingDirectory?: string;
        env?: Record<string, string>;
      }) => {
        if (args.command === 'test -e "$SANDBOX_PATH"') {
          return {
            exitCode: opts?.markerCheckExitCode ?? (opts?.markerExists ? 0 : 1),
            stdout: '',
            stderr: '',
          };
        }
        const isDirectoryCreation =
          args.command === 'mkdir -p "$BOOTSTRAP_DIR"';
        return {
          exitCode: isDirectoryCreation
            ? (opts?.directoryExitCode ?? 0)
            : (opts?.commandExitCode ?? 0),
          stdout: 'ok',
          stderr: opts?.runFailureMessage ?? '',
          ...(opts?.truncatedOutput ? { stderrLength: 100_000 } : {}),
        };
      },
    );
    const session = {
      description: 'mock',
      readTextFile,
      stat,
      writeTextFile,
      run,
    } as unknown as SandboxSession;
    return { session, readTextFile, stat, writeTextFile, run };
  }

  it('skips when the marker file is present', async () => {
    const markerPath = bootstrapMarkerPath({
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    const { session, readTextFile, writeTextFile, run } = makeMockSession({
      markerExists: true,
    });
    await applyBootstrapRecipe({
      session,
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith({
      command: 'test -e "$SANDBOX_PATH"',
      env: { SANDBOX_PATH: markerPath },
      maxOutputLength: expect.any(Number),
      abortSignal: undefined,
    });
    // The sandbox-writable marker is probed for, never read into the host.
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('does not treat a failed marker check as an existing marker', async () => {
    const { session, writeTextFile, run } = makeMockSession({
      markerCheckExitCode: 2,
    });
    await expect(
      applyBootstrapRecipe({
        session,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(/Failed to check whether sandbox path exists \(exit 2\)/);
    expect(run).toHaveBeenCalledTimes(1);
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('creates the bootstrap directory, writes files, runs commands there, and writes the marker', async () => {
    const { session, writeTextFile, run } = makeMockSession();
    await applyBootstrapRecipe({
      session,
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    expect(writeTextFile).toHaveBeenCalledTimes(
      baseRecipe.files.length + 1, // recipe files + marker
    );
    // One marker probe plus the directory creation and recipe commands.
    expect(run).toHaveBeenCalledTimes(baseRecipe.commands.length + 2);
    expect(run).toHaveBeenNthCalledWith(1, {
      command: 'test -e "$SANDBOX_PATH"',
      env: {
        SANDBOX_PATH: '/tmp/harness/demo/.bootstrap-idtest1234567890.ok',
      },
      maxOutputLength: expect.any(Number),
      abortSignal: undefined,
    });
    expect(run).toHaveBeenNthCalledWith(2, {
      command: 'mkdir -p "$BOOTSTRAP_DIR"',
      env: { BOOTSTRAP_DIR: '/tmp/harness/demo' },
      maxOutputLength: expect.any(Number),
      abortSignal: undefined,
    });
    // Recipe command output is only used in error messages.
    expect(run.mock.calls[2]?.[0].maxOutputLength).toBe(
      MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    );
    expect(run.mock.calls.map(([args]) => args.workingDirectory)).toEqual([
      undefined,
      undefined,
      '/tmp/harness/demo',
      '/tmp/harness/demo',
    ]);
    expect(run.mock.invocationCallOrder[0]).toBeLessThan(
      writeTextFile.mock.invocationCallOrder[0],
    );
    const lastWrite = writeTextFile.mock.calls.at(-1)![0];
    expect(lastWrite.path).toBe(
      bootstrapMarkerPath({
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    );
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
    const { session, readTextFile, writeTextFile, run } = makeMockSession();

    await applyBootstrapRecipe({
      session,
      recipe: relativeRecipe,
      identity,
      stateDirectory,
    });

    expect(readTextFile).not.toHaveBeenCalled();
    expect(run).toHaveBeenNthCalledWith(1, {
      command: 'test -e "$SANDBOX_PATH"',
      env: {
        SANDBOX_PATH:
          '/work/.harness-bootstrap/demo/.bootstrap-idtest1234567890.ok',
      },
      maxOutputLength: expect.any(Number),
      abortSignal: undefined,
    });
    expect(writeTextFile.mock.calls.map(([args]) => args.path)).toEqual([
      '/work/.harness-bootstrap/demo/file.txt',
      '/work/.harness-bootstrap/demo/.bootstrap-idtest1234567890.ok',
    ]);
    expect(run.mock.calls.map(([args]) => args.workingDirectory)).toEqual([
      undefined,
      undefined,
      '/work/.harness-bootstrap/demo',
      '/work/.harness-bootstrap/demo',
    ]);
  });

  it('throws when a command exits non-zero and skips the marker write', async () => {
    const { session, writeTextFile, run } = makeMockSession({
      commandExitCode: 7,
      runFailureMessage: 'boom',
    });
    await expect(
      applyBootstrapRecipe({
        session,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(/Bootstrap command failed.*exit 7.*boom/s);
    // One marker probe, the directory creation, and the first recipe command.
    expect(run).toHaveBeenCalledTimes(3);
    const markerWrites = writeTextFile.mock.calls.filter(
      ([args]) =>
        args.path ===
        bootstrapMarkerPath({
          recipe: baseRecipe,
          identity,
          stateDirectory,
        }),
    );
    expect(markerWrites).toHaveLength(0);
  });

  it('notes when a failed command output was truncated', async () => {
    const { session } = makeMockSession({
      commandExitCode: 7,
      runFailureMessage: 'boom',
      truncatedOutput: true,
    });
    await expect(
      applyBootstrapRecipe({
        session,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(/boom\n\(output truncated at 4 of 100000 characters\)/);
  });

  it('stops before writing files when bootstrap directory creation fails', async () => {
    const { session, writeTextFile, run } = makeMockSession({
      directoryExitCode: 9,
      runFailureMessage: 'mkdir failed',
    });

    await expect(
      applyBootstrapRecipe({
        session,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(
      /Failed to create bootstrap directory.*exit 9.*mkdir failed/s,
    );
    // The marker probe and the failed directory creation.
    expect(run).toHaveBeenCalledTimes(2);
    expect(writeTextFile).not.toHaveBeenCalled();
  });
});

describe('BOOTSTRAP_SCHEMA_VERSION', () => {
  it('is a positive integer', () => {
    expect(Number.isInteger(BOOTSTRAP_SCHEMA_VERSION)).toBe(true);
    expect(BOOTSTRAP_SCHEMA_VERSION).toBeGreaterThan(0);
  });
});
