import { execFile } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile as readHostFile,
  rm,
  symlink,
  writeFile as writeHostFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClineRemoteOps } from './cline-remote-ops';

const execFileAsync = promisify(execFile);
const WORK_DIR = '/sandbox/work/cline-s1';

function encodeBase64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

type RunInput = {
  command: string;
  workingDirectory?: string;
  abortSignal?: AbortSignal;
};

type RunResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

function createFakeSandbox({
  files = new Map<string, string>(),
  run = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' })),
  realpath,
  existingPaths = new Set([WORK_DIR]),
}: {
  files?: Map<string, string>;
  run?: (input: RunInput) => Promise<RunResult>;
  realpath?: (inputPath: string) => string | null;
  existingPaths?: Set<string>;
} = {}) {
  const sandboxRun = vi.fn(async (input: RunInput) => {
    const realpathResult = mockRealpathCommand({
      command: input.command,
      files,
      existingPaths,
      realpath,
    });
    return realpathResult ?? run(input);
  });
  const readTextFile = vi.fn(
    async ({ path }: { path: string }) => files.get(path) ?? null,
  );
  const writeTextFile = vi.fn(
    async ({ path, content }: { path: string; content: string }) => {
      files.set(path, content);
    },
  );
  const sandbox = {
    run: sandboxRun,
    readTextFile,
    writeTextFile,
  } as unknown as Experimental_SandboxSession;
  return { sandbox, files, run: sandboxRun, readTextFile, writeTextFile };
}

function mockRealpathCommand({
  command,
  files,
  existingPaths,
  realpath,
}: {
  command: string;
  files: Map<string, string>;
  existingPaths: Set<string>;
  realpath: ((inputPath: string) => string | null) | undefined;
}): { exitCode: number; stdout: string; stderr: string } | undefined {
  if (!command.includes('realpath')) {
    return undefined;
  }

  const target = command
    .match(/^target='((?:[^']|'\\'')*)'$/m)?.[1]
    ?.replace(/'\\''/g, "'");
  const workdir =
    command
      .match(/^workdir='((?:[^']|'\\'')*)'$/m)?.[1]
      ?.replace(/'\\''/g, "'") ?? WORK_DIR;
  if (!target) {
    return { exitCode: 3, stdout: 'ERR FAILED\nE\n', stderr: '' };
  }

  const isWritableResolution = command.includes('resolve_missing=');
  const resolved = realpath
    ? realpath(target)
    : isWritableResolution || files.has(target) || existingPaths.has(target)
      ? target
      : null;

  if (resolved === null) {
    return {
      exitCode: isWritableResolution ? 3 : 2,
      stdout: isWritableResolution ? 'ERR FAILED\nE\n' : 'ERR NOT_FOUND\nE\n',
      stderr: '',
    };
  }

  const resolvedWorkDir = realpath ? (realpath(workdir) ?? workdir) : workdir;
  return {
    exitCode: 0,
    stdout: `W ${encodeBase64(resolvedWorkDir)}\nP ${encodeBase64(resolved)}\nE\n`,
    stderr: '',
  };
}

describe('resolvePath', () => {
  it('resolves relative paths against the work dir', () => {
    const { sandbox } = createFakeSandbox();
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(ops.resolvePath('src/index.ts')).toBe(`${WORK_DIR}/src/index.ts`);
    expect(ops.resolvePath('./a/../b.txt')).toBe(`${WORK_DIR}/b.txt`);
  });

  it('keeps absolute paths inside the workspace', () => {
    const { sandbox } = createFakeSandbox();
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(ops.resolvePath(`${WORK_DIR}/src/index.ts`)).toBe(
      `${WORK_DIR}/src/index.ts`,
    );
  });

  it('rejects absolute, traversal, sibling-session, and prefix escapes', () => {
    const { sandbox } = createFakeSandbox();
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    expect(() => ops.resolvePath('/etc/hosts')).toThrow(
      /escapes the workspace/,
    );
    expect(() => ops.resolvePath('../../../root/.ssh/id_ed25519')).toThrow(
      /escapes the workspace/,
    );
    expect(() => ops.resolvePath('../cline-s2/.env')).toThrow(
      /escapes the workspace/,
    );
    expect(() => ops.resolvePath(`${WORK_DIR}-other/.env`)).toThrow(
      /escapes the workspace/,
    );
  });

  it('allows workspace entries whose names begin with two dots', () => {
    const { sandbox } = createFakeSandbox();
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(ops.resolvePath('..config')).toBe(`${WORK_DIR}/..config`);
  });
});

describe('file operations', () => {
  it('reads existing files and errors on missing ones', async () => {
    const { sandbox } = createFakeSandbox({
      files: new Map([[`${WORK_DIR}/a.txt`, 'contents']]),
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(await ops.readFile('a.txt')).toBe('contents');
    await expect(ops.readFile('missing.txt')).rejects.toThrow(
      'File not found: missing.txt',
    );
  });

  it('writes files at resolved paths', async () => {
    const { sandbox, files } = createFakeSandbox();
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    await ops.writeFile('nested/b.txt', 'data');
    expect(files.get(`${WORK_DIR}/nested/b.txt`)).toBe('data');
  });

  it('edits by exact string replacement (first occurrence)', async () => {
    const { sandbox, files } = createFakeSandbox({
      files: new Map([[`${WORK_DIR}/c.txt`, 'one two one']]),
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    await ops.editFile('c.txt', 'one', 'ONE');
    expect(files.get(`${WORK_DIR}/c.txt`)).toBe('ONE two one');
  });

  it('errors when the edit target text is missing', async () => {
    const { sandbox } = createFakeSandbox({
      files: new Map([[`${WORK_DIR}/c.txt`, 'abc']]),
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    await expect(ops.editFile('c.txt', 'zzz', 'yyy')).rejects.toThrow(
      'Text to replace was not found in c.txt',
    );
  });

  it('rejects traversal through every file operation before sandbox I/O', async () => {
    const { sandbox, readTextFile, writeTextFile, run } = createFakeSandbox();
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    const siblingPath = '../cline-s2/.env';

    await expect(ops.readFile(siblingPath)).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.writeFile(siblingPath, 'owned')).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.editFile(siblingPath, 'a', 'b')).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.grep('secret', { path: siblingPath })).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.glob('*', siblingPath)).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.ls(siblingPath)).rejects.toThrow(/escapes the workspace/);

    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeTextFile).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('rejects symlinks that resolve outside the workspace', async () => {
    const linkedPath = `${WORK_DIR}/linked-secret`;
    const outsidePath = '/sandbox/work/cline-s2/.env';
    const { sandbox, readTextFile, writeTextFile } = createFakeSandbox({
      files: new Map([[outsidePath, 'SECRET=value']]),
      existingPaths: new Set([WORK_DIR, linkedPath]),
      realpath: inputPath =>
        inputPath === linkedPath ? outsidePath : inputPath,
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    await expect(ops.readFile('linked-secret')).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.grep('SECRET', { path: 'linked-secret' })).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.glob('*', 'linked-secret')).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.ls('linked-secret')).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(ops.writeFile('linked-secret', 'owned')).rejects.toThrow(
      /escapes the workspace/,
    );
    await expect(
      ops.editFile('linked-secret', 'SECRET', 'owned'),
    ).rejects.toThrow(/escapes the workspace/);

    expect(readTextFile).not.toHaveBeenCalled();
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('rejects new writes whose closest existing ancestor escapes', async () => {
    const linkedPath = `${WORK_DIR}/linked-dir/new.txt`;
    const outsidePath = '/sandbox/work/cline-s2/new.txt';
    const { sandbox, writeTextFile } = createFakeSandbox({
      realpath: inputPath =>
        inputPath === linkedPath ? outsidePath : inputPath,
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    await expect(ops.writeFile('linked-dir/new.txt', 'owned')).rejects.toThrow(
      /escapes the workspace/,
    );
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('rejects writes through dangling symlinks', async () => {
    const linkedPath = `${WORK_DIR}/dangling-link`;
    const { sandbox, writeTextFile } = createFakeSandbox({
      existingPaths: new Set([WORK_DIR, linkedPath]),
      realpath: inputPath => (inputPath === linkedPath ? null : inputPath),
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    await expect(ops.writeFile('dangling-link', 'owned')).rejects.toThrow(
      /Unable to resolve path/,
    );
    expect(writeTextFile).not.toHaveBeenCalled();
  });

  it('uses canonical targets when symlinks remain inside the workspace', async () => {
    const linkedPath = `${WORK_DIR}/linked-file`;
    const targetPath = `${WORK_DIR}/target.txt`;
    const { sandbox, files } = createFakeSandbox({
      files: new Map([[targetPath, 'original']]),
      existingPaths: new Set([WORK_DIR, linkedPath]),
      realpath: inputPath =>
        inputPath === linkedPath ? targetPath : inputPath,
    });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    expect(await ops.readFile('linked-file')).toBe('original');
    await ops.writeFile('linked-file', 'updated');
    expect(files.get(targetPath)).toBe('updated');
  });
});

describe('bash', () => {
  it('runs commands in the work dir and returns combined output', async () => {
    const run = vi.fn(async () => ({
      exitCode: 3,
      stdout: 'out',
      stderr: 'err',
    }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    const result = await ops.bash('false');
    expect(result).toEqual({ output: 'outerr', exitCode: 3 });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ command: 'false', workingDirectory: WORK_DIR }),
    );
  });

  it('aborts on timeout', async () => {
    const run = vi.fn(
      async ({ abortSignal }: { abortSignal?: AbortSignal }) =>
        new Promise<RunResult>((_resolve, reject) => {
          abortSignal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    await expect(ops.bash('sleep 60', { timeout: 0.01 })).rejects.toThrow(
      'aborted',
    );
  });
});

describe('glob', () => {
  it('filters find output through the glob pattern', async () => {
    const run = vi.fn(async () => ({
      exitCode: 0,
      stdout: [
        `${WORK_DIR}/src/index.ts`,
        `${WORK_DIR}/src/util.js`,
        `${WORK_DIR}/README.md`,
      ].join('\n'),
      stderr: '',
    }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(await ops.glob('**/*.ts')).toEqual(['src/index.ts']);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        command: expect.stringContaining(
          `! -path '${WORK_DIR}' \\( -name .git -o -name node_modules \\) -prune -o -type f -print`,
        ),
      }),
    );
  });

  it('errors when the search path is missing', async () => {
    const run = vi.fn(async () => ({
      exitCode: 2,
      stdout: '__CLINE_FIND_NOT_FOUND__\n',
      stderr: '',
    }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    await expect(ops.glob('*', 'missing')).rejects.toThrow(
      'Path not found: missing',
    );
  });

  it('handles pathological adjacent extglob patterns without backtracking stalls', async () => {
    const run = vi.fn(async () => ({
      exitCode: 0,
      stdout: `${WORK_DIR}/${'a'.repeat(34)}!\n${WORK_DIR}/src/index.ts\n`,
      stderr: '',
    }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    const start = performance.now();
    expect(await ops.glob('+(a|aa)+(a|aa)+(a|aa)b')).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it('rejects oversized glob patterns before running find in the sandbox', async () => {
    const run = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    await expect(ops.glob('a'.repeat(5_000))).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('ls', () => {
  it('lists, strips indicators, sorts, and limits entries', async () => {
    const run = vi.fn(async () => ({
      exitCode: 0,
      stdout: 'b.txt\nsub/\na.sh*\n',
      stderr: '',
    }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(await ops.ls('.', 2)).toEqual(['a.sh', 'b.txt']);
  });
});

describe('grep', () => {
  it('returns a friendly message when nothing matches', async () => {
    const run = vi.fn(async () => ({ exitCode: 1, stdout: '', stderr: '' }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });
    expect(await ops.grep('needle')).toBe('No matches found');
  });

  it('does not follow symlinks discovered during recursive searches', async () => {
    const run = vi.fn(async (_input: RunInput) => ({
      exitCode: 1,
      stdout: '',
      stderr: '',
    }));
    const { sandbox } = createFakeSandbox({ run });
    const ops = createClineRemoteOps({ sandbox, workDir: WORK_DIR });

    await ops.grep('needle');

    const grepCommand = run.mock.calls.find(([input]) =>
      input.command.includes('grep '),
    )?.[0].command;
    expect(grepCommand).toContain("grep '-r'");
    expect(grepCommand).not.toContain("'-R'");
  });
});

describe
  .skipIf(process.platform === 'win32')
  .each(['realpath', 'readlink'] as const)(
  'canonical path resolution with real /bin/sh and %s',
  resolver => {
    const tempDirs: string[] = [];

    afterEach(async () => {
      await Promise.all(
        tempDirs
          .splice(0)
          .map(dir => rm(dir, { recursive: true, force: true })),
      );
    });

    async function setupRealSandbox(options?: { workDirName?: string }) {
      const root = await mkdtemp(join(tmpdir(), 'cline-remote-ops-'));
      tempDirs.push(root);
      const workDir = join(root, options?.workDirName ?? 'work');
      const bin = join(root, 'bin');
      await mkdir(workDir);
      await mkdir(bin);

      for (const command of [
        'sh',
        'base64',
        'tr',
        'grep',
        'head',
        'find',
        'ls',
        resolver,
      ]) {
        const { stdout } = await execFileAsync('/bin/sh', [
          '-c',
          'command -v "$1"',
          '--',
          command,
        ]);
        await symlink(stdout.trim(), join(bin, command));
      }

      const run = async ({
        command,
        workingDirectory,
        abortSignal,
      }: RunInput): Promise<RunResult> => {
        try {
          const { stdout, stderr } = await execFileAsync(
            '/bin/sh',
            ['-c', command],
            {
              cwd: workingDirectory ?? workDir,
              env: { PATH: bin, NODE_ENV: 'test' },
              signal: abortSignal,
              maxBuffer: 8 * 1024 * 1024,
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
      };

      const sandbox = {
        run,
        readTextFile: async ({ path: filePath }: { path: string }) => {
          try {
            return await readHostFile(filePath, 'utf8');
          } catch {
            return null;
          }
        },
        writeTextFile: async ({
          path: filePath,
          content,
        }: {
          path: string;
          content: string;
        }) => {
          await mkdir(dirname(filePath), { recursive: true });
          await writeHostFile(filePath, content, 'utf8');
        },
      } as unknown as Experimental_SandboxSession;

      return { root, workDir, bin, sandbox };
    }

    it.each(['\n', '\n\n', '\n__AI_SDK_CLINE_PATH_FRAME__\n'])(
      'preserves filename suffix %j on reads, edits, and writes instead of opening a colliding outside symlink',
      async suffix => {
        const { root, workDir, sandbox } = await setupRealSandbox();
        const outside = join(root, 'outside-secret.txt');
        await writeHostFile(outside, 'OUTSIDE_SECRET');
        const name = `probe${suffix}`;
        await writeHostFile(join(workDir, name), 'BENIGN_BEFORE');
        await symlink(outside, join(workDir, 'probe'));
        await symlink(name, join(workDir, 'alias.txt'));

        const ops = createClineRemoteOps({ sandbox, workDir });

        expect(await ops.readFile('alias.txt')).toBe('BENIGN_BEFORE');
        expect(await ops.readFile(name)).toBe('BENIGN_BEFORE');
        await expect(ops.readFile('probe')).rejects.toThrow(
          /escapes the workspace/,
        );

        await ops.editFile('alias.txt', 'BENIGN_BEFORE', 'BENIGN_EDITED');
        expect(await readHostFile(join(workDir, name), 'utf8')).toBe(
          'BENIGN_EDITED',
        );
        expect(await readHostFile(outside, 'utf8')).toBe('OUTSIDE_SECRET');

        await ops.writeFile(name, 'BENIGN_WRITTEN');
        expect(await readHostFile(join(workDir, name), 'utf8')).toBe(
          'BENIGN_WRITTEN',
        );
        expect(await readHostFile(outside, 'utf8')).toBe('OUTSIDE_SECRET');
      },
    );

    it('preserves trailing newlines in non-existent writable paths and missing parent segments', async () => {
      const { root, workDir, sandbox } = await setupRealSandbox();
      const outsideFile = join(root, 'outside-file.txt');
      const outsideDir = join(root, 'outside-dir');
      await writeHostFile(outsideFile, 'ORIGINAL_OUTSIDE_FILE');
      await mkdir(outsideDir);
      await symlink(outsideFile, join(workDir, 'missing'));
      await symlink(outsideDir, join(workDir, 'dir'));

      const ops = createClineRemoteOps({ sandbox, workDir });

      await ops.writeFile('missing\n', 'BENIGN_NEW');
      expect(await readHostFile(join(workDir, 'missing\n'), 'utf8')).toBe(
        'BENIGN_NEW',
      );
      expect(await readHostFile(outsideFile, 'utf8')).toBe(
        'ORIGINAL_OUTSIDE_FILE',
      );

      await ops.writeFile('dir\n/nested\n/note\n', 'BENIGN_NESTED');
      expect(
        await readHostFile(
          join(workDir, 'dir\n', 'nested\n', 'note\n'),
          'utf8',
        ),
      ).toBe('BENIGN_NESTED');
      await expect(
        readHostFile(join(outsideDir, 'nested', 'note'), 'utf8'),
      ).rejects.toThrow();
    });

    it('rejects symlinks whose outside target contains an embedded newline followed by workDir', async () => {
      const { root, workDir, sandbox } = await setupRealSandbox();
      const fakeDir = join(root, `escape\n${workDir}`);
      await mkdir(fakeDir, { recursive: true });
      await writeHostFile(join(fakeDir, 'ok.txt'), 'OUTSIDE_EMBEDDED');
      await writeHostFile(join(workDir, 'ok.txt'), 'INSIDE_OK');
      await symlink(join(fakeDir, 'ok.txt'), join(workDir, 'embedded-link'));

      const ops = createClineRemoteOps({ sandbox, workDir });

      await expect(ops.readFile('embedded-link')).rejects.toThrow(
        /escapes the workspace/,
      );
      await expect(ops.writeFile('embedded-link', 'PWNED')).rejects.toThrow(
        /escapes the workspace/,
      );
      expect(await readHostFile(join(workDir, 'ok.txt'), 'utf8')).toBe(
        'INSIDE_OK',
      );
    });

    it('preserves trailing newlines in workDir itself and rejects sibling workDir escapes', async () => {
      const { root, workDir, sandbox } = await setupRealSandbox({
        workDirName: 'work\n\n',
      });
      await mkdir(join(root, 'work'));
      await writeHostFile(join(root, 'work', 'secret.txt'), 'OUTSIDE_SECRET');
      await writeHostFile(join(workDir, 'ok.txt'), 'BENIGN');
      await symlink('../work/secret.txt', join(workDir, 'escape.txt'));

      const ops = createClineRemoteOps({ sandbox, workDir });

      expect(await ops.readFile('ok.txt')).toBe('BENIGN');
      await expect(ops.readFile('escape.txt')).rejects.toThrow(
        /escapes the workspace/,
      );
    });

    it('fails closed when the resolver exits non-zero or omits a trailing newline delimiter', async () => {
      const { bin, workDir, sandbox } = await setupRealSandbox();
      await writeHostFile(join(workDir, 'ok.txt'), 'MUST_NOT_LOAD');

      const ops = createClineRemoteOps({ sandbox, workDir });

      await rm(join(bin, resolver));
      await writeHostFile(
        join(bin, resolver),
        '#!/bin/sh\nprintf "%s\\n" "$1"\nexit 1\n',
        { mode: 0o755 },
      );
      await expect(ops.readFile('ok.txt')).rejects.toThrow(
        /Unable to resolve path/,
      );
      await expect(ops.writeFile('new.txt', 'data')).rejects.toThrow(
        /Unable to resolve path/,
      );

      await rm(join(bin, resolver));
      await writeHostFile(
        join(bin, resolver),
        '#!/bin/sh\nprintf "%s" "$1"\nexit 0\n',
        { mode: 0o755 },
      );
      await expect(ops.readFile('ok.txt')).rejects.toThrow(
        /Unable to resolve path/,
      );
      await expect(ops.writeFile('new.txt', 'data')).rejects.toThrow(
        /Unable to resolve path/,
      );
    });
  },
);
