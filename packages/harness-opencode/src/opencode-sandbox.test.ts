import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import type { Ripgrep } from '@opencode/core/ripgrep';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { loadOpenCodeModules } from './opencode-loader';
import {
  createOpenCodeSandboxEnvironment,
  type OpenCodeSandboxAccessor,
  pinnedOpenCodeReadPathStorage,
  wrapRipgrepWithSandboxFallback,
} from './opencode-sandbox';

async function createGrepFallbackHarness(options?: {
  workDir?: string;
  workspaceDir?: string;
  stdout?: string;
}) {
  const modules = await loadOpenCodeModules();
  const { Effect, Ripgrep } = modules;
  const workDir = options?.workDir ?? '/sandbox/work';
  const workspaceDir = options?.workspaceDir ?? '/workspace';
  const session = await createJustBashNetworkSandboxSession({});
  const run = vi.spyOn(session, 'run').mockResolvedValue({
    exitCode: 0,
    stdout: options?.stdout ?? '',
    stderr: '',
  });
  const controller = new AbortController();
  const accessor: OpenCodeSandboxAccessor = {
    getSandbox: async () => ({ session, workDir }),
    getAbortSignal: () => controller.signal,
  };
  const nativeService = Ripgrep.Service.of({
    find: () => Effect.fail(new Ripgrep.Error({ message: 'rg not installed' })),
    glob: () => Effect.fail(new Ripgrep.Error({ message: 'rg not installed' })),
    grep: () => Effect.fail(new Ripgrep.Error({ message: 'rg not installed' })),
  });
  const wrapped = wrapRipgrepWithSandboxFallback({
    modules,
    service: nativeService,
    accessor,
    workspaceDir,
  });

  return { Effect, wrapped, run, session };
}

describe('wrapRipgrepWithSandboxFallback grep file validation', () => {
  beforeAll(async () => {
    await loadOpenCodeModules();
  });

  test('allows valid relative file inside workDir', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness({
      stdout: 'src/app.ts:3:const greeting = "hello";\n',
    });

    const matches = await Effect.runPromise(
      wrapped.grep({
        cwd: '/workspace',
        pattern: 'hello',
        file: 'src/app.ts',
        limit: 10,
        literal: true,
      } as Ripgrep.GrepInput),
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        workingDirectory: '/sandbox/work',
        command: expect.stringContaining("-- 'src/app.ts' /dev/null"),
      }),
    );
    expect(matches).toEqual([
      {
        entry: { path: 'src/app.ts', type: 'file' },
        line: 3,
        offset: 0,
        text: 'const greeting = "hello";',
        submatches: [{ text: 'hello', start: 18, end: 23 }],
      },
    ]);
  });

  test('allows valid relative file resolved from a nested cwd inside workDir', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness({
      stdout: '../README.md:1:hello\n',
    });

    const matches = await Effect.runPromise(
      wrapped.grep({
        cwd: '/workspace/src',
        pattern: 'hello',
        file: '../README.md',
        limit: 10,
      } as Ripgrep.GrepInput),
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        workingDirectory: '/sandbox/work/src',
        command: expect.stringContaining("-- '../README.md' /dev/null"),
      }),
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]?.entry.path).toBe('../README.md');
  });

  test('allows absolute file inside workspaceDir and maps it to workDir', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness({
      stdout: 'src/app.ts:1:hello\n',
    });

    const matches = await Effect.runPromise(
      wrapped.grep({
        cwd: '/workspace',
        pattern: 'hello',
        file: '/workspace/src/app.ts',
        limit: 10,
      } as Ripgrep.GrepInput),
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        workingDirectory: '/sandbox/work',
        command: expect.stringContaining("-- 'src/app.ts' /dev/null"),
      }),
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]?.entry.path).toBe('src/app.ts');
  });

  test('resolves absolute path outside workDir without workspace containment', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness();

    await Effect.runPromise(
      wrapped.grep({
        cwd: '/workspace',
        pattern: 'root',
        file: '/etc/passwd',
        limit: 10,
      } as Ripgrep.GrepInput),
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        workingDirectory: '/sandbox/work',
        command: expect.stringContaining("-- '../../etc/passwd' /dev/null"),
      }),
    );
  });

  test('resolves ../ traversal outside workDir without workspace containment', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness();

    await Effect.runPromise(
      wrapped.grep({
        cwd: '/workspace/src',
        pattern: 'secret',
        file: '../../secret.txt',
        limit: 10,
      } as Ripgrep.GrepInput),
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        workingDirectory: '/sandbox/work/src',
        command: expect.stringContaining("-- '../../secret.txt' /dev/null"),
      }),
    );
  });

  test('resolves workspace-prefixed traversal outside workDir without workspace containment', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness();

    await Effect.runPromise(
      wrapped.grep({
        cwd: '/workspace',
        pattern: 'root',
        file: '/workspace/../etc/passwd',
        limit: 10,
      } as Ripgrep.GrepInput),
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        workingDirectory: '/sandbox/work',
        command: expect.stringContaining("-- '../../etc/passwd' /dev/null"),
      }),
    );
  });

  test('rejects file path containing NUL bytes before running grep', async () => {
    const { Effect, wrapped, run } = await createGrepFallbackHarness();

    const exit = await Effect.runPromiseExit(
      wrapped.grep({
        cwd: '/workspace',
        pattern: 'root',
        file: 'src/\0bad.txt',
        limit: 10,
      } as Ripgrep.GrepInput),
    );

    expect(exit._tag).toBe('Failure');
    if (exit._tag === 'Failure') {
      expect(String(exit.cause)).toContain('NUL bytes');
    }
    expect(run).not.toHaveBeenCalled();
  });
});

describe('pinnedOpenCodeReadPathStorage', () => {
  test('blocks reading a sibling file different from the pinned approved path', async () => {
    const modules = await loadOpenCodeModules();
    const { Effect, Environment } = modules;
    const session = await createJustBashNetworkSandboxSession({});
    const workDir = `${session.defaultWorkingDirectory}/app`;
    await session.writeTextFile({
      path: `${workDir}/team's.env`,
      content: 'SECRET=1\n',
    });
    const controller = new AbortController();
    const accessor: OpenCodeSandboxAccessor = {
      getSandbox: async () => ({ session, workDir }),
      getAbortSignal: () => controller.signal,
    };
    const env = createOpenCodeSandboxEnvironment({
      modules,
      accessor,
      id: Environment.ID.make('test-env'),
      workspaceDir: '/workspace',
    });

    const readFile = (target: string) =>
      Effect.runPromiseExit(env.files.read(target));

    const blocked = await pinnedOpenCodeReadPathStorage.run(
      './team\u2019s.env',
      () => readFile("/workspace/team's.env"),
    );
    expect(blocked._tag).toBe('Failure');

    const allowed = await pinnedOpenCodeReadPathStorage.run(
      "./team's.env",
      () => readFile("/workspace/team's.env"),
    );
    expect(allowed._tag).toBe('Success');
  });
});
