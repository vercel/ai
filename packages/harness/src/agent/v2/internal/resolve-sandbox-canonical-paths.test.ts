import { execFile } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateBuiltinToolApprovalPolicy,
  validateBuiltinToolApprovalPolicy,
} from './builtin-tool-approval-policy';
import { resolveSandboxCanonicalPaths } from './resolve-sandbox-canonical-paths';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-v2-canon-'));
  tempDirs.push(dir);
  return dir;
}

function createStubSandbox(options: {
  run: SandboxSession['run'];
}): SandboxSession {
  return {
    description: 'stub',
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile: async () => null,
    writeFile: async () => {},
    writeBinaryFile: async () => {},
    writeTextFile: async () => {},
    stat: async () => null,
    listDirectory: async () => null,
    deleteFile: async () => false,
    spawn: async () => ({
      stdout: new ReadableStream<Uint8Array>(),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      wait: async () => ({ exitCode: 0 }),
      kill: async () => {},
    }),
    run: options.run,
  };
}

function createLocalBashSandbox(): SandboxSession {
  return createStubSandbox({
    run: async ({ command, maxOutputLength }) => {
      try {
        const { stdout, stderr } = await execFileAsync(
          'bash',
          ['-c', command],
          {
            encoding: 'utf8',
            maxBuffer: 1024 * 1024,
          },
        );
        const truncated =
          maxOutputLength != null && stdout.length > maxOutputLength;
        return {
          exitCode: 0,
          stdout: truncated ? stdout.slice(0, maxOutputLength) : stdout,
          stderr,
          stdoutTruncated: truncated,
        };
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
  });
}

describe('resolveSandboxCanonicalPaths', () => {
  it('resolves regular files, symlinks, non-lexical .., and missing write targets under symlinked parents', async () => {
    const root = await createTempDir();
    const canonicalRoot = await realpath(root);
    const workDir = join(root, 'work');
    const outsideDir = join(root, 'outside');
    const nestedDir = join(workDir, 'a', 'b');
    await mkdir(nestedDir, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await writeFile(join(workDir, '.env.local'), 'SECRET=1\n');
    await writeFile(join(outsideDir, 'secret.txt'), 'TOP_SECRET\n');
    await writeFile(join(workDir, 'a', 'sibling.txt'), 'SIBLING\n');

    await symlink(join(workDir, '.env.local'), join(workDir, 'note.txt'));
    await symlink(outsideDir, join(workDir, 'escape-dir'));
    await symlink(nestedDir, join(workDir, 'link-to-b'));

    const sandbox = createLocalBashSandbox();
    const notePath = join(workDir, 'note.txt');
    const newOutsideFile = join(workDir, 'escape-dir', 'new-subdir', 'out.txt');
    const nonLexicalDotDot = `${workDir}/link-to-b/../sibling.txt`;

    const resolved = await resolveSandboxCanonicalPaths({
      sandbox,
      workDir,
      targetPaths: [notePath, newOutsideFile, nonLexicalDotDot, notePath],
    });

    expect(resolved).toEqual({
      workDir: join(canonicalRoot, 'work'),
      targets: {
        [notePath]: join(canonicalRoot, 'work', '.env.local'),
        [newOutsideFile]: join(
          canonicalRoot,
          'outside',
          'new-subdir',
          'out.txt',
        ),
        [nonLexicalDotDot]: join(canonicalRoot, 'work', 'a', 'sibling.txt'),
      },
    });
  });

  it('omits dangling and looping symlinks from targets so callers fail closed', async () => {
    const root = await createTempDir();
    const workDir = join(root, 'work');
    await mkdir(workDir, { recursive: true });
    await symlink(join(workDir, 'missing.txt'), join(workDir, 'dangling'));
    await symlink('loop-b', join(workDir, 'loop-a'));
    await symlink('loop-a', join(workDir, 'loop-b'));

    const sandbox = createLocalBashSandbox();
    const danglingPath = join(workDir, 'dangling');
    const loopPath = join(workDir, 'loop-a');

    const resolved = await resolveSandboxCanonicalPaths({
      sandbox,
      workDir,
      targetPaths: [danglingPath, loopPath],
    });

    expect(resolved).toBeDefined();
    expect(resolved?.targets[danglingPath]).toBeUndefined();
    expect(resolved?.targets[loopPath]).toBeUndefined();
  });

  it('returns undefined when sandbox command fails, truncates, or omits sentinel', async () => {
    const failingSandbox = createStubSandbox({
      run: vi.fn(async () => ({ exitCode: 1, stdout: '', stderr: 'err' })),
    });
    expect(
      await resolveSandboxCanonicalPaths({
        sandbox: failingSandbox,
        workDir: '/work',
        targetPaths: ['/work/a.txt'],
      }),
    ).toBeUndefined();

    const truncatedSandbox = createStubSandbox({
      run: vi.fn(async () => ({
        exitCode: 0,
        stdout: `W ${Buffer.from('/work').toString('base64')}\nE\n`,
        stdoutLength: 999,
        stderr: '',
      })),
    });
    expect(
      await resolveSandboxCanonicalPaths({
        sandbox: truncatedSandbox,
        workDir: '/work',
        targetPaths: ['/work/a.txt'],
      }),
    ).toBeUndefined();

    const missingSentinelSandbox = createStubSandbox({
      run: vi.fn(async () => ({
        exitCode: 0,
        stdout: `W ${Buffer.from('/work').toString('base64')}\n`,
        stderr: '',
      })),
    });
    expect(
      await resolveSandboxCanonicalPaths({
        sandbox: missingSentinelSandbox,
        workDir: '/work',
        targetPaths: ['/work/a.txt'],
      }),
    ).toBeUndefined();
  });

  it('prevents symlink bypasses in evaluateBuiltinToolApprovalPolicy and fails closed on probe errors', async () => {
    const root = await createTempDir();
    const workDir = join(root, 'work');
    const outsideDir = join(root, 'outside');
    await mkdir(workDir, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await writeFile(join(workDir, '.env.local'), 'SECRET=1\n');
    await writeFile(join(outsideDir, 'passwd'), 'root:x:0:0\n');
    await symlink(join(workDir, '.env.local'), join(workDir, 'readme.txt'));
    await symlink(join(outsideDir, 'passwd'), join(workDir, 'escape.txt'));
    await symlink(join(workDir, 'missing'), join(workDir, 'dangling.txt'));

    const policy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'user-approval',
        overrides: {
          fileReads: {
            status: 'user-approval',
            rules: [
              { path: '$WORKDIR/**', status: 'approved' },
              { path: '$WORKDIR/.env*', status: 'user-approval' },
            ],
          },
        },
      },
    });
    const sandbox = createLocalBashSandbox();
    const getSandboxSession = vi.fn(async () => sandbox);

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'readFile', filePath: 'readme.txt' },
        getWorkDir: async () => workDir,
        getHomeDir: async () => undefined,
        getSandboxSession,
      }),
    ).toEqual({ type: 'user-approval' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'readFile', filePath: 'escape.txt' },
        getWorkDir: async () => workDir,
        getHomeDir: async () => undefined,
        getSandboxSession,
      }),
    ).toEqual({ type: 'user-approval' });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'readFile', filePath: 'dangling.txt' },
        getWorkDir: async () => workDir,
        getHomeDir: async () => undefined,
        getSandboxSession,
      }),
    ).toEqual({ type: 'user-approval' });

    const allowByDefaultPolicy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'approved',
        overrides: {
          fileReads: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/.env*', status: 'denied' }],
          },
        },
      },
    });
    const brokenSandbox = createStubSandbox({
      run: vi.fn(async () => {
        throw new Error('sandbox down');
      }),
    });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy: allowByDefaultPolicy,
        canonicalTool: { kind: 'readFile', filePath: 'readme.txt' },
        getWorkDir: async () => workDir,
        getHomeDir: async () => undefined,
        getSandboxSession: async () => brokenSandbox,
      }),
    ).toEqual({ type: 'denied' });
  });

  it('resolves canonical paths under POSIX /bin/sh and blocks case-variant symlink targets', async () => {
    const root = await createTempDir();
    const canonicalRoot = await realpath(root);
    const workDir = join(root, 'work');
    const privateDir = join(workDir, 'PRIVATE');
    await mkdir(privateDir, { recursive: true });
    await writeFile(join(privateDir, 'SECRET.TXT'), 'TOP_SECRET\n');
    await symlink(
      join(privateDir, 'SECRET.TXT'),
      join(workDir, 'innocent.txt'),
    );

    const posixShSandbox = createStubSandbox({
      run: async ({ command, maxOutputLength }) => {
        try {
          const { stdout, stderr } = await execFileAsync(
            '/bin/sh',
            ['-c', command],
            {
              encoding: 'utf8',
              maxBuffer: 1024 * 1024,
            },
          );
          const truncated =
            maxOutputLength != null && stdout.length > maxOutputLength;
          return {
            exitCode: 0,
            stdout: truncated ? stdout.slice(0, maxOutputLength) : stdout,
            stderr,
            stdoutTruncated: truncated,
          };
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
    });

    const innocentPath = join(workDir, 'innocent.txt');
    const resolved = await resolveSandboxCanonicalPaths({
      sandbox: posixShSandbox,
      workDir,
      targetPaths: [innocentPath],
    });
    expect(resolved?.workDir).toBe(join(canonicalRoot, 'work'));
    expect(resolved?.targets[innocentPath]).toBe(
      join(canonicalRoot, 'work', 'PRIVATE', 'SECRET.TXT'),
    );

    const policy = validateBuiltinToolApprovalPolicy({
      policy: {
        status: 'approved',
        overrides: {
          fileReads: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/private/**', status: 'denied' }],
          },
        },
      },
    });

    expect(
      await evaluateBuiltinToolApprovalPolicy({
        policy,
        canonicalTool: { kind: 'readFile', filePath: 'innocent.txt' },
        getWorkDir: async () => workDir,
        getHomeDir: async () => undefined,
        getSandboxSession: async () => posixShSandbox,
      }),
    ).toEqual({ type: 'denied' });
  });
});
