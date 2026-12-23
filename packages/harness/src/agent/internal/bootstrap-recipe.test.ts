import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    exitCode?: number;
    runFailureMessage?: string;
    truncatedOutput?: boolean;
  }): {
    session: SandboxSession;
    readTextFile: ReturnType<typeof vi.fn>;
    stat: ReturnType<typeof vi.fn>;
    writeTextFile: ReturnType<typeof vi.fn>;
    run: ReturnType<typeof vi.fn>;
  } {
    const readTextFile = vi.fn(async () => null);
    const stat = vi.fn(async () => null);
    const writeTextFile = vi.fn(async () => {});
    const run = vi.fn(
      async (_args: {
        command: string;
        workingDirectory?: string;
        env?: Record<string, string>;
      }) => ({
        exitCode: opts?.exitCode ?? 0,
        stdout: 'ok',
        stderr: opts?.runFailureMessage ?? '',
        ...(opts?.truncatedOutput ? { stderrLength: 100_000 } : {}),
      }),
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

  it('runs marker check, mkdir, file writes, commands, and marker creation in a single shell command', async () => {
    const { session, readTextFile, writeTextFile, run } = makeMockSession();
    await applyBootstrapRecipe({
      session,
      recipe: baseRecipe,
      identity,
      stateDirectory,
    });
    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeTextFile).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    const [call] = run.mock.calls[0];
    expect(call.maxOutputLength).toBe(MAX_DIAGNOSTIC_OUTPUT_LENGTH);
    expect(call.abortSignal).toBeUndefined();
    expect(call.env).toEqual({
      BOOTSTRAP_DIR: '/tmp/harness/demo',
      BOOTSTRAP_MARKER: '/tmp/harness/demo/.bootstrap-idtest1234567890.ok',
      BOOTSTRAP_FILE_PATH_0: '/tmp/harness/demo/a.txt',
      BOOTSTRAP_FILE_PATH_1: '/tmp/harness/demo/b.txt',
    });
    expect(call.command).toBe(
      [
        'if test -e "$BOOTSTRAP_MARKER"; then exit 0; else _rc=$?; [ "$_rc" -eq 1 ] || exit "$_rc"; fi',
        'set -e',
        'mkdir -p "$BOOTSTRAP_DIR"',
        "printf '%s' 'one' > \"$BOOTSTRAP_FILE_PATH_0\"",
        "printf '%s' 'two' > \"$BOOTSTRAP_FILE_PATH_1\"",
        'cd "$BOOTSTRAP_DIR"',
        'set +e',
        '(\n:\necho first\n)',
        '_rc=$?',
        '[ "$_rc" -eq 0 ] || exit "$_rc"',
        'set -e',
        'set +e',
        '(\n:\necho second\n)',
        '_rc=$?',
        '[ "$_rc" -eq 0 ] || exit "$_rc"',
        'set -e',
        ': > "$BOOTSTRAP_MARKER"',
      ].join('\n'),
    );
  });

  it('falls back to writeTextFile for oversized recipe files and skips when marker exists', async () => {
    const bigRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '/tmp/harness/demo',
      files: [
        { path: '/tmp/harness/demo/sub/big.txt', content: 'x'.repeat(140_000) },
      ],
      commands: [{ command: 'echo ok' }],
    };

    const markerPresentRun = vi.fn(async (args: { command: string }) => ({
      exitCode: args.command === 'test -e "$SANDBOX_PATH"' ? 0 : 1,
      stdout: '',
      stderr: '',
    }));
    const markerPresentWrite = vi.fn(async () => {});
    await applyBootstrapRecipe({
      session: {
        run: markerPresentRun,
        writeTextFile: markerPresentWrite,
      } as unknown as SandboxSession,
      recipe: bigRecipe,
      identity,
      stateDirectory,
    });
    expect(markerPresentRun).toHaveBeenCalledTimes(1);
    expect(markerPresentRun.mock.calls[0]?.[0].command).toBe(
      'test -e "$SANDBOX_PATH"',
    );
    expect(markerPresentWrite).not.toHaveBeenCalled();

    const coldRun = vi.fn(
      async (args: { command: string; env?: Record<string, string> }) => ({
        exitCode: args.command === 'test -e "$SANDBOX_PATH"' ? 1 : 0,
        stdout: '',
        stderr: '',
      }),
    );
    const coldWrite = vi.fn(async () => {});
    await applyBootstrapRecipe({
      session: {
        run: coldRun,
        writeTextFile: coldWrite,
      } as unknown as SandboxSession,
      recipe: bigRecipe,
      identity,
      stateDirectory,
    });
    expect(coldWrite).toHaveBeenCalledTimes(1);
    expect(coldWrite).toHaveBeenCalledWith({
      path: '/tmp/harness/demo/sub/big.txt',
      content: 'x'.repeat(140_000),
      abortSignal: undefined,
    });
    expect(coldRun).toHaveBeenCalledTimes(3);
    expect(coldRun.mock.calls[1]?.[0].env).toEqual({
      BOOTSTRAP_DIR_0: '/tmp/harness/demo',
      BOOTSTRAP_DIR_1: '/tmp/harness/demo/sub',
    });
  });

  it('falls back to writeTextFile when a recipe file contains NUL bytes', async () => {
    const nulRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '/tmp/harness/demo',
      files: [{ path: '/tmp/harness/demo/bin.dat', content: 'a\0b' }],
      commands: [{ command: 'echo ok' }],
    };
    const run = vi.fn(async (args: { command: string }) => ({
      exitCode: args.command === 'test -e "$SANDBOX_PATH"' ? 1 : 0,
      stdout: '',
      stderr: '',
    }));
    const writeTextFile = vi.fn(async () => {});

    await applyBootstrapRecipe({
      session: { run, writeTextFile } as unknown as SandboxSession,
      recipe: nulRecipe,
      identity,
      stateDirectory,
    });

    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/tmp/harness/demo/bin.dat',
      content: 'a\0b',
      abortSignal: undefined,
    });
    for (const [call] of run.mock.calls) {
      expect(call.command).not.toContain('\0');
    }
  });

  it('wraps empty, comment-only, and intermediate-failure commands safely without set -e interference', async () => {
    const edgeRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '/tmp/harness/demo',
      files: [],
      commands: [
        { command: '' },
        { command: '   ' },
        { command: '# comment only' },
        {
          command:
            'false; rc=$?; if [ "$rc" -eq 1 ]; then printf recovered; fi',
        },
      ],
    };
    const { session, run } = makeMockSession();

    await applyBootstrapRecipe({
      session,
      recipe: edgeRecipe,
      identity,
      stateDirectory,
    });

    const [call] = run.mock.calls[0];
    expect(call.command).toContain('(\n:\n\n)');
    expect(call.command).toContain('(\n:\n# comment only\n)');
    expect(call.command).toContain(
      'set +e\n(\n:\nfalse; rc=$?; if [ "$rc" -eq 1 ]; then printf recovered; fi\n)\n_rc=$?',
    );
  });

  it('runs oversized commands individually in fallback instead of concatenating them past the shell arg limit', async () => {
    const cmd1 = `echo "${'a'.repeat(70_000)}"`;
    const cmd2 = `echo "${'b'.repeat(70_000)}"`;
    const bigCommandsRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '/tmp/harness/demo',
      files: [],
      commands: [{ command: cmd1 }, { command: cmd2 }],
    };
    const run = vi.fn(
      async (args: { command: string; workingDirectory?: string }) => ({
        exitCode: args.command === 'test -e "$SANDBOX_PATH"' ? 1 : 0,
        stdout: '',
        stderr: '',
      }),
    );
    const writeTextFile = vi.fn(async () => {});

    await applyBootstrapRecipe({
      session: { run, writeTextFile } as unknown as SandboxSession,
      recipe: bigCommandsRecipe,
      identity,
      stateDirectory,
    });

    expect(run).toHaveBeenCalledTimes(4);
    expect(run.mock.calls[2]?.[0]).toMatchObject({
      command: cmd1,
      workingDirectory: '/tmp/harness/demo',
    });
    expect(run.mock.calls[3]?.[0]).toMatchObject({
      command: cmd2,
      workingDirectory: '/tmp/harness/demo',
    });
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/tmp/harness/demo/.bootstrap-idtest1234567890.ok',
      content: '',
      abortSignal: undefined,
    });
  });

  it('deduplicates duplicate file paths keeping the last entry in fallback mode', async () => {
    const dupRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '/tmp/harness/demo',
      files: [
        { path: '/tmp/harness/demo/cfg.txt', content: 'x'.repeat(140_000) },
        { path: '/tmp/harness/demo/cfg.txt', content: 'override' },
      ],
      commands: [{ command: 'echo ok' }],
    };
    const run = vi.fn(async (args: { command: string }) => ({
      exitCode: args.command === 'test -e "$SANDBOX_PATH"' ? 1 : 0,
      stdout: '',
      stderr: '',
    }));
    const writeTextFile = vi.fn(async () => {});

    await applyBootstrapRecipe({
      session: { run, writeTextFile } as unknown as SandboxSession,
      recipe: dupRecipe,
      identity,
      stateDirectory,
    });

    expect(writeTextFile).toHaveBeenCalledTimes(1);
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/tmp/harness/demo/cfg.txt',
      content: 'override',
      abortSignal: undefined,
    });
  });

  it('resolves relative paths, creates nested file directories, and escapes single quotes', async () => {
    const relativeRecipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: '.harness-bootstrap/demo',
      files: [
        {
          path: '.harness-bootstrap/demo/sub/file.txt',
          content: "it's $HOME `quoted`",
        },
      ],
      commands: [{ command: 'echo first' }],
    };
    const { session, run } = makeMockSession();

    await applyBootstrapRecipe({
      session,
      recipe: relativeRecipe,
      identity,
      stateDirectory,
    });

    expect(run).toHaveBeenCalledTimes(1);
    const [call] = run.mock.calls[0];
    expect(call.env).toEqual({
      BOOTSTRAP_DIR: '/work/.harness-bootstrap/demo',
      BOOTSTRAP_MARKER:
        '/work/.harness-bootstrap/demo/.bootstrap-idtest1234567890.ok',
      BOOTSTRAP_FILE_DIR_0: '/work/.harness-bootstrap/demo/sub',
      BOOTSTRAP_FILE_PATH_0: '/work/.harness-bootstrap/demo/sub/file.txt',
    });
    expect(call.command).toContain('mkdir -p "$BOOTSTRAP_FILE_DIR_0"');
    expect(call.command).toContain(
      "printf '%s' 'it'\\''s $HOME `quoted`' > \"$BOOTSTRAP_FILE_PATH_0\"",
    );
  });

  it('throws when the bootstrap command exits non-zero', async () => {
    const { session, run } = makeMockSession({
      exitCode: 7,
      runFailureMessage: 'boom',
    });
    await expect(
      applyBootstrapRecipe({
        session,
        recipe: baseRecipe,
        identity,
        stateDirectory,
      }),
    ).rejects.toThrow(/Bootstrap failed for harness 'demo' \(exit 7\):\nboom/);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('notes when a failed command output was truncated', async () => {
    const { session } = makeMockSession({
      exitCode: 7,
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
});

describe('BOOTSTRAP_SCHEMA_VERSION', () => {
  it('is a positive integer', () => {
    expect(Number.isInteger(BOOTSTRAP_SCHEMA_VERSION)).toBe(true);
    expect(BOOTSTRAP_SCHEMA_VERSION).toBeGreaterThan(0);
  });
});

describe('applyBootstrapRecipe shell execution', () => {
  const execFileAsync = promisify(execFile);
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  function createLocalBashSession(): SandboxSession {
    return {
      description: 'local-bash',
      readTextFile: async ({ path }: { path: string }) => {
        try {
          return await readFile(path, 'utf8');
        } catch {
          return null;
        }
      },
      writeTextFile: async ({
        path,
        content,
      }: {
        path: string;
        content: string;
      }) => {
        await writeFile(path, content, 'utf8');
      },
      run: async ({
        command,
        workingDirectory,
        env,
      }: {
        command: string;
        workingDirectory?: string;
        env?: Record<string, string>;
      }) => {
        try {
          const { stdout, stderr } = await execFileAsync(
            'bash',
            ['-c', command],
            {
              cwd: workingDirectory,
              env: { ...process.env, ...env },
              encoding: 'utf8',
              maxBuffer: 1024 * 1024,
            },
          );
          return { exitCode: 0, stdout, stderr };
        } catch (error) {
          const err = error as {
            code?: number;
            stdout?: string;
            stderr?: string;
          };
          return {
            exitCode: typeof err.code === 'number' ? err.code : 1,
            stdout: err.stdout ?? '',
            stderr: err.stderr ?? '',
          };
        }
      },
    } as unknown as SandboxSession;
  }

  it('executes the generated script for cold bootstrap and skips idempotently on warm rerun', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'harness-bootstrap-recipe-'));
    tempDirs.push(dir);
    const session = createLocalBashSession();
    const recipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: 'demo',
      files: [
        {
          path: 'demo/nested/config.txt',
          content: "it's $HOME `literal`",
        },
      ],
      commands: [
        { command: '' },
        { command: '# comment only' },
        {
          command:
            'false; rc=$?; if [ "$rc" -eq 1 ]; then echo ready >> result; fi',
        },
      ],
    };
    const recipeIdentity = await hashHarnessBootstrap(recipe);

    await applyBootstrapRecipe({
      session,
      recipe,
      identity: recipeIdentity,
      stateDirectory: dir,
    });
    await applyBootstrapRecipe({
      session,
      recipe,
      identity: recipeIdentity,
      stateDirectory: dir,
    });

    expect(await readFile(join(dir, 'demo/nested/config.txt'), 'utf8')).toBe(
      "it's $HOME `literal`",
    );
    expect(await readFile(join(dir, 'demo/result'), 'utf8')).toBe('ready\n');
  });

  it('fails without creating the marker when a recipe command exits non-zero', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'harness-bootstrap-recipe-'));
    tempDirs.push(dir);
    const session = createLocalBashSession();
    const recipe: HarnessV1Bootstrap = {
      harnessId: 'demo',
      bootstrapDir: 'demo',
      files: [],
      commands: [{ command: 'echo fail-msg >&2; exit 7' }],
    };
    const recipeIdentity = await hashHarnessBootstrap(recipe);

    await expect(
      applyBootstrapRecipe({
        session,
        recipe,
        identity: recipeIdentity,
        stateDirectory: dir,
      }),
    ).rejects.toThrow(
      /Bootstrap failed for harness 'demo' \(exit 7\):\nfail-msg/,
    );

    const markerPath = bootstrapMarkerPath({
      recipe,
      identity: recipeIdentity,
      stateDirectory: dir,
    });
    await expect(readFile(markerPath, 'utf8')).rejects.toThrow();
  });
});
