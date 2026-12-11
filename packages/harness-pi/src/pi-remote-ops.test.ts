import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { shellQuote } from '@ai-sdk/harness/utils';
import type {
  Experimental_SandboxWorkspace,
  Experimental_SandboxWriteFile,
} from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { createPiPathMapper, type PiFileToolPathPolicy } from './pi-paths';
import {
  createPiRemoteOps,
  resolvePiSandboxPathOrParent,
} from './pi-remote-ops';
import {
  createJustBashTestSandbox,
  formatMockDeniedMetaLine,
} from './test-helpers';

type RunCalls = Array<{
  command: string;
  workingDirectory?: string;
}>;
type ReadCalls = string[];
type WriteCalls = Array<{ path: string; content: string }>;

const execFileAsync = promisify(execFile);

function makeMockSandbox(behaviors: {
  run?: (command: string) => {
    stdout?: string;
    stderr?: string;
    exitCode?: number;
  };
  realpath?: (path: string) => string | null;
  realpathBytes?: (path: string) => Uint8Array | undefined;
  readBinary?: (path: string) => Uint8Array | null;
}): {
  sandbox: Experimental_SandboxWorkspace;
  runCalls: RunCalls;
  readCalls: ReadCalls;
  writeCalls: WriteCalls;
} {
  const runCalls: RunCalls = [];
  const readCalls: ReadCalls = [];
  const writeCalls: WriteCalls = [];

  const sandbox: Experimental_SandboxWorkspace = {
    run: vi.fn(
      async ({
        command,
        workingDirectory,
      }: {
        command: string;
        workingDirectory?: string;
      }) => {
        runCalls.push({ command, workingDirectory });
        const result =
          mockRealpathCommand(
            command,
            behaviors.realpath,
            behaviors.realpathBytes,
          ) ??
          behaviors.run?.(command) ??
          {};
        return {
          exitCode: result.exitCode ?? 0,
          stdout: result.stdout ?? '',
          stderr: result.stderr ?? '',
        };
      },
    ),
    readBinaryFile: vi.fn(async ({ path }: { path: string }) => {
      readCalls.push(path);
      return behaviors.readBinary?.(path) ?? null;
    }),
    readFiles: vi.fn(),
    readFile: vi.fn(),
    readTextFile: vi.fn(),
    writeFiles: vi.fn(
      async ({
        files,
      }: {
        files: ReadonlyArray<Experimental_SandboxWriteFile>;
      }) => {
        for (const entry of files) {
          writeCalls.push({
            path: entry.path,
            content:
              typeof entry.content === 'string'
                ? entry.content
                : entry.content instanceof Uint8Array
                  ? new TextDecoder().decode(entry.content)
                  : await new Response(entry.content).text(),
          });
        }
      },
    ),
    spawn: vi.fn(),
  };

  return { sandbox, runCalls, readCalls, writeCalls };
}

function mockRealpathCommand(
  command: string,
  resolvePath: ((path: string) => string | null) | undefined,
  resolveBytes: ((path: string) => Uint8Array | undefined) | undefined,
): { stdout?: string; stderr?: string; exitCode?: number } | undefined {
  if (!command.includes('realpath')) {
    return undefined;
  }

  const targets = [...command.matchAll(/target='([^']+)'/g)].map(
    match => match[1],
  );
  if (targets.length === 0) return undefined;
  const frame = command.match(/realpath_marker='([^']+)'/)?.[1];
  let stdout = '';
  const resolvedTargets: string[] = [];
  for (const target of targets) {
    const resolvedPath = resolvePath ? resolvePath(target) : target;
    if (resolvedPath === null)
      return { stdout: stdout + '__PI_REALPATH_NOT_FOUND__\n', exitCode: 2 };
    resolvedTargets.push(resolvedPath);
    const resolvedBytes =
      resolveBytes?.(target) ?? Buffer.from(resolvedPath, 'utf8');
    const outputPath = command.includes('base64')
      ? Buffer.from(resolvedBytes).toString('base64')
      : new TextDecoder().decode(resolvedBytes);
    stdout += frame == null ? resolvedPath + '\n' : outputPath + frame;
  }
  stdout += formatMockDeniedMetaLine({
    command,
    rawTarget: targets[0],
    resolvedTarget: resolvedTargets[0],
  });
  return { stdout };
}

const sandboxWorkDir = '/sandbox/workspace';

function makeOps(behaviors: Parameters<typeof makeMockSandbox>[0]) {
  const env = makeMockSandbox(behaviors);
  const paths = createPiPathMapper({
    sandboxWorkDir,
    readableRoots: [{ sandboxDir: '/home/vercel-sandbox/.agents/skills' }],
  });
  const ops = createPiRemoteOps({ sandbox: env.sandbox, paths });
  return { ...env, paths, ops };
}

describe('createPiRemoteOps with just-bash', () => {
  it('supports file operations with the seeded realpath command', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      const realpath = await sandbox.run({ command: 'realpath /tmp' });
      expect(realpath.exitCode).toBe(0);
      expect(realpath.stdout).toBe('/tmp\n');
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/notes.md`,
            content: 'alpha\n',
          },
        ],
      });

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({ sandboxWorkDir }),
      });

      expect((await ops.readBuffer('notes.md')).toString('utf8')).toBe(
        'alpha\n',
      );
      await ops.writeFile('created.md', 'created\n');
      await expect(ops.editFile('notes.md', 'alpha', 'beta')).resolves.toBe(
        'beta\n',
      );
      await expect(ops.findFiles('*.md', '.')).resolves.toEqual([
        'created.md',
        'notes.md',
      ]);
    } finally {
      await session.delete();
    }
  });

  it('resolves chained workspace symlinks for file operations', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      const setup = await sandbox.run({
        command: [
          `mkdir -p ${sandboxWorkDir}/target/docs`,
          `printf 'read content\\n' > ${sandboxWorkDir}/target/docs/read.txt`,
          `printf 'old content\\n' > ${sandboxWorkDir}/target/docs/edit.txt`,
          `printf 'search needle\\n' > ${sandboxWorkDir}/target/docs/search.txt`,
          `ln -s target ${sandboxWorkDir}/intermediate`,
          `ln -s intermediate/docs ${sandboxWorkDir}/linked-docs`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      // just-bash grep does not support every flag used by grepFiles. Run the
      // path probe in just-bash, then capture only the final grep command so
      // the test can assert that it receives the canonical target path.
      const grepCommands: string[] = [];
      const sandboxWithGrep = new Proxy(sandbox, {
        get(target, property) {
          if (property === 'run') {
            return async (input: { command: string }) => {
              if (input.command.includes('grep ')) {
                grepCommands.push(input.command);
                return {
                  exitCode: 0,
                  stdout: 'target/docs/search.txt:1:search needle\n',
                  stderr: '',
                };
              }
              return target.run(input);
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const ops = createPiRemoteOps({
        sandbox: sandboxWithGrep,
        paths: createPiPathMapper({ sandboxWorkDir }),
      });

      expect(
        (await ops.readBuffer('linked-docs/read.txt')).toString('utf8'),
      ).toBe('read content\n');

      await ops.writeFile('linked-docs/written.txt', 'written content\n');
      await expect(
        sandbox.readTextFile({
          path: `${sandboxWorkDir}/target/docs/written.txt`,
        }),
      ).resolves.toBe('written content\n');

      await expect(
        ops.editFile('linked-docs/edit.txt', 'old', 'updated'),
      ).resolves.toBe('updated content\n');
      await expect(
        sandbox.readTextFile({
          path: `${sandboxWorkDir}/target/docs/edit.txt`,
        }),
      ).resolves.toBe('updated content\n');

      await expect(ops.listDirectory('linked-docs')).resolves.toEqual([
        'edit.txt',
        'read.txt',
        'search.txt',
        'written.txt',
      ]);
      await expect(ops.findFiles('*.txt', 'linked-docs')).resolves.toEqual([
        'edit.txt',
        'read.txt',
        'search.txt',
        'written.txt',
      ]);
      await expect(
        ops.grepFiles('needle', {
          path: 'linked-docs',
          literal: true,
        }),
      ).resolves.toContain('search.txt:1:search needle');
      expect(grepCommands).toHaveLength(1);
      expect(grepCommands[0]).toContain('target/docs');
      expect(grepCommands[0]).not.toContain('linked-docs');
    } finally {
      await session.delete();
    }
  });

  it('preserves trailing whitespace in canonical paths', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();
    const outsideReadPath = '/sandbox/outside/read-secret.txt';
    const outsideWritePath = '/sandbox/outside/write-target.txt';
    const insideReadPath = `${sandboxWorkDir}/read-target `;
    const insideWritePath = `${sandboxWorkDir}/write-target `;

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: outsideReadPath,
            content: 'outside read\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: outsideWritePath,
            content: 'outside write\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: insideReadPath,
            content: 'inside read\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: insideWritePath,
            content: 'inside write\n',
          },
        ],
      });

      const setup = await sandbox.run({
        command: [
          `ln -s ${shellQuote(outsideReadPath)} ${shellQuote(`${sandboxWorkDir}/read-target`)}`,
          `ln -s ${shellQuote('read-target ')} ${shellQuote(`${sandboxWorkDir}/read-alias`)}`,
          `ln -s ${shellQuote(outsideWritePath)} ${shellQuote(`${sandboxWorkDir}/write-target`)}`,
          `ln -s ${shellQuote('write-target ')} ${shellQuote(`${sandboxWorkDir}/write-alias`)}`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      await expect(ops.readBuffer('read-alias')).resolves.toEqual(
        Buffer.from('inside read\n'),
      );
      await ops.writeFile('write-alias', 'updated inside\n');
      await expect(
        sandbox.readTextFile({ path: insideWritePath }),
      ).resolves.toBe('updated inside\n');
      await expect(
        sandbox.readTextFile({ path: outsideWritePath }),
      ).resolves.toBe('outside write\n');
    } finally {
      await sandboxSession.delete();
    }
  });

  it('preserves newlines in canonical paths', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();
    const insideReadPath = `${sandboxWorkDir}/read\nname`;
    const insideWritePath = `${sandboxWorkDir}/write\nname`;

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: insideReadPath,
            content: 'newline read\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: insideWritePath,
            content: 'newline write\n',
          },
        ],
      });

      const setup = await sandbox.run({
        command: [
          `ln -s ${shellQuote('read\nname')} ${shellQuote(`${sandboxWorkDir}/newline-read-alias`)}`,
          `ln -s ${shellQuote('write\nname')} ${shellQuote(`${sandboxWorkDir}/newline-write-alias`)}`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      await expect(ops.readBuffer('newline-read-alias')).resolves.toEqual(
        Buffer.from('newline read\n'),
      );
      await ops.writeFile('newline-write-alias', 'updated newline\n');
      await expect(
        sandbox.readTextFile({ path: insideWritePath }),
      ).resolves.toBe('updated newline\n');
    } finally {
      await sandboxSession.delete();
    }
  });

  it('preserves trailing newlines in canonical paths', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();
    const outsideReadPath = '/sandbox/outside/trailing-read.txt';
    const outsideWritePath = '/sandbox/outside/trailing-write.txt';
    const insideReadPath = `${sandboxWorkDir}/trailing-read\n`;
    const insideWritePath = `${sandboxWorkDir}/trailing-write\n`;

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: outsideReadPath,
            content: 'outside trailing read\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: outsideWritePath,
            content: 'outside trailing write\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: insideReadPath,
            content: 'inside trailing read\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: insideWritePath,
            content: 'inside trailing write\n',
          },
        ],
      });

      const setup = await sandbox.run({
        command: [
          `ln -s ${shellQuote(outsideReadPath)} ${shellQuote(`${sandboxWorkDir}/trailing-read`)}`,
          `ln -s ${shellQuote('trailing-read\n')} ${shellQuote(`${sandboxWorkDir}/trailing-read-alias`)}`,
          `ln -s ${shellQuote(outsideWritePath)} ${shellQuote(`${sandboxWorkDir}/trailing-write`)}`,
          `ln -s ${shellQuote('trailing-write\n')} ${shellQuote(`${sandboxWorkDir}/trailing-write-alias`)}`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      await expect(ops.readBuffer('trailing-read-alias')).resolves.toEqual(
        Buffer.from('inside trailing read\n'),
      );
      await ops.writeFile('trailing-write-alias', 'updated trailing\n');
      await expect(
        sandbox.readTextFile({ path: insideWritePath }),
      ).resolves.toBe('updated trailing\n');
      await expect(
        sandbox.readTextFile({ path: outsideWritePath }),
      ).resolves.toBe('outside trailing write\n');
    } finally {
      await sandboxSession.delete();
    }
  });

  it('rejects intermediate workspace symlinks outside readable roots', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      const outsideDir = '/sandbox/outside';
      const setup = await sandbox.run({
        command: [
          `mkdir -p ${outsideDir}`,
          `printf 'outside secret\\n' > ${outsideDir}/secret.txt`,
          `printf 'old outside\\n' > ${outsideDir}/edit.txt`,
          `ln -s ../outside ${sandboxWorkDir}/outside-link`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({ sandboxWorkDir }),
      });

      await expect(ops.readBuffer('outside-link/secret.txt')).rejects.toThrow(
        /escapes the readable roots/,
      );
      await expect(
        ops.writeFile('outside-link/written.txt', 'should not be written\n'),
      ).rejects.toThrow(/escapes the workspace/);
      await expect(
        ops.editFile('outside-link/edit.txt', 'old', 'updated'),
      ).rejects.toThrow(/escapes the readable roots/);
      await expect(ops.findFiles('*.txt', 'outside-link')).rejects.toThrow(
        /escapes the readable roots/,
      );
      await expect(
        ops.grepFiles('secret', {
          path: 'outside-link',
          literal: true,
        }),
      ).rejects.toThrow(/escapes the readable roots/);

      await expect(
        sandbox.readTextFile({ path: `${outsideDir}/edit.txt` }),
      ).resolves.toBe('old outside\n');
      await expect(
        sandbox.readTextFile({ path: `${outsideDir}/written.txt` }),
      ).resolves.toBeNull();
    } finally {
      await session.delete();
    }
  });
});

async function makeJustBashOps() {
  const sandboxSession = await createJustBashTestSandbox({
    cwd: sandboxWorkDir,
  });
  const sandbox = sandboxSession.workspace;
  const ops = createPiRemoteOps({
    sandbox,
    paths: createPiPathMapper({ sandboxWorkDir }),
  });

  return { sandboxSession, sandbox, ops };
}

function makeNativeShellOps(workDir: string) {
  const canonicalWorkDir = realpathSync.native(workDir);
  const sandbox = {
    async run({
      command,
      workingDirectory,
      env,
    }: {
      command: string;
      workingDirectory?: string;
      env?: Record<string, string>;
    }) {
      try {
        const result = await execFileAsync('bash', ['-c', command], {
          cwd: workingDirectory,
          env: { ...process.env, ...env },
          encoding: 'utf8',
        });
        return { exitCode: 0, ...result };
      } catch (error) {
        const result = error as {
          code?: number;
          stdout?: string;
          stderr?: string;
        };
        return {
          exitCode: typeof result.code === 'number' ? result.code : 1,
          stdout: result.stdout ?? '',
          stderr: result.stderr ?? '',
        };
      }
    },
  } as unknown as Experimental_SandboxWorkspace;

  return createPiRemoteOps({
    sandbox,
    paths: createPiPathMapper({
      sandboxWorkDir: canonicalWorkDir,
    }),
  });
}

function createNativeFileSandbox(options: {
  readonly readCalls: string[];
  readonly writeCalls: WriteCalls;
  readonly shellPrelude?: string;
}): Experimental_SandboxWorkspace {
  const decodeOutput = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (value instanceof Uint8Array) return new TextDecoder().decode(value);
    return '';
  };

  return {
    run: vi.fn(
      async ({
        command,
        workingDirectory,
        env,
      }: {
        command: string;
        workingDirectory?: string;
        env?: Record<string, string>;
      }) => {
        const script = options.shellPrelude
          ? `${options.shellPrelude}\n${command}`
          : command;
        try {
          const result = await execFileAsync('bash', ['-c', script], {
            cwd: workingDirectory,
            env: { ...process.env, ...env },
            encoding: 'buffer',
          });
          return {
            exitCode: 0,
            stdout: decodeOutput(result.stdout),
            stderr: decodeOutput(result.stderr),
          };
        } catch (error) {
          const result = error as {
            code?: number;
            stdout?: Uint8Array | string;
            stderr?: Uint8Array | string;
          };
          return {
            exitCode: typeof result.code === 'number' ? result.code : 1,
            stdout: decodeOutput(result.stdout),
            stderr: decodeOutput(result.stderr),
          };
        }
      },
    ),
    readBinaryFile: vi.fn(async ({ path: inputPath }: { path: string }) => {
      options.readCalls.push(inputPath);
      try {
        return await readFile(inputPath);
      } catch (error) {
        if ((error as { code?: unknown }).code === 'ENOENT') return null;
        throw error;
      }
    }),
    readFiles: vi.fn(),
    readFile: vi.fn(),
    readTextFile: vi.fn(),
    writeFiles: vi.fn(
      async ({
        files,
      }: {
        files: ReadonlyArray<Experimental_SandboxWriteFile>;
      }) => {
        for (const entry of files) {
          const content =
            typeof entry.content === 'string'
              ? entry.content
              : entry.content instanceof Uint8Array
                ? new TextDecoder().decode(entry.content)
                : await new Response(entry.content).text();
          options.writeCalls.push({ path: entry.path, content });
          await writeFile(entry.path, content);
        }
      },
    ),
    spawn: vi.fn(),
  };
}

describe('createPiRemoteOps.readBuffer', () => {
  it('reads via readBinaryFile and returns a Buffer', async () => {
    const env = makeOps({
      readBinary: p =>
        p === `${sandboxWorkDir}/hello.txt`
          ? new TextEncoder().encode('hi')
          : null,
    });
    const buf = await env.ops.readBuffer('hello.txt');
    expect(buf.toString('utf8')).toBe('hi');
  });

  it('throws when file does not exist', async () => {
    const env = makeOps({ readBinary: () => null });
    await expect(env.ops.readBuffer('nope.txt')).rejects.toThrow(
      /Path not found/,
    );
  });

  it('reads configured sandbox skill roots', async () => {
    const skillPath =
      '/home/vercel-sandbox/.agents/skills/weather-codes/SKILL.md';
    const env = makeOps({
      readBinary: p =>
        p === skillPath ? new TextEncoder().encode('skill') : null,
    });
    const buf = await env.ops.readBuffer(skillPath);
    expect(buf.toString('utf8')).toBe('skill');
  });

  it('rejects workspace symlinks that resolve outside readable roots', async () => {
    const outsideSecretPath = '/home/vercel-sandbox/CODEX_API_KEY';
    const env = makeOps({
      realpath: p =>
        p === `${sandboxWorkDir}/repo-controlled-secret-link`
          ? outsideSecretPath
          : p,
      readBinary: p =>
        p === outsideSecretPath
          ? new TextEncoder().encode('CODEX_API_KEY=secret')
          : null,
    });

    await expect(
      env.ops.readBuffer('repo-controlled-secret-link'),
    ).rejects.toThrow(/escapes the readable roots/);
    expect(env.readCalls).toEqual([]);
  });

  it('rejects canonical paths with invalid UTF-8 before file access', async () => {
    const aliasPath = `${sandboxWorkDir}/raw-alias`;
    const invalidCanonicalPath = Buffer.from(
      `${sandboxWorkDir}/raw-\xff`,
      'latin1',
    );
    const replacementCanonicalPath = `${sandboxWorkDir}/raw-�`;
    const env = makeOps({
      realpathBytes: path =>
        path === aliasPath ? invalidCanonicalPath : undefined,
      readBinary: path =>
        path === replacementCanonicalPath
          ? new TextEncoder().encode('outside secret')
          : null,
    });

    await expect(env.ops.readBuffer('raw-alias')).rejects.toThrow(
      /Unable to resolve path/,
    );
    await expect(
      env.ops.writeFile('raw-alias', 'should not be written'),
    ).rejects.toThrow(/Unable to resolve path/);
    expect(env.readCalls).toEqual([]);
    expect(env.writeCalls).toEqual([]);
  });

  it.each([
    { name: 'malformed base64', record: 'not-base64!' },
    { name: 'invalid UTF-8', record: Buffer.from([0xff]).toString('base64') },
    {
      name: 'relative path',
      record: Buffer.from('relative').toString('base64'),
    },
  ])(
    'rejects a later configured root record with $name',
    async ({ record }) => {
      const root = '/tmp/pi-artifacts';
      const { sandbox, readCalls, writeCalls } = makeMockSandbox({});
      vi.mocked(sandbox.run).mockResolvedValue({
        exitCode: 0,
        stdout: [
          Buffer.from(`${sandboxWorkDir}/notes.txt`).toString('base64'),
          Buffer.from(sandboxWorkDir).toString('base64'),
          record,
          '',
        ].join('__PI_REALPATH_FRAME__'),
        stderr: '',
      });
      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          writableRoots: [root],
        }),
      });

      await expect(ops.readBuffer('notes.txt')).rejects.toThrow(
        `Unable to resolve path: ${root}`,
      );
      await expect(ops.writeFile('notes.txt', 'blocked')).rejects.toThrow(
        `Unable to resolve path: ${root}`,
      );
      expect(readCalls).toEqual([]);
      expect(writeCalls).toEqual([]);
    },
  );

  it('rejects invalid UTF-8 paths from native shell output', async () => {
    const workDir = await mkdtemp(path.join(tmpdir(), 'pi-invalid-path-'));
    const workspace = path.join(workDir, 'workspace');
    const outside = path.join(workDir, 'outside');
    const aliasPath = path.join(workspace, 'raw-alias');
    const replacementPath = path.join(workspace, 'raw-�');
    const outsideSecretPath = path.join(outside, 'secret.txt');
    const readCalls: string[] = [];
    const writeCalls: WriteCalls = [];

    try {
      await mkdir(workspace);
      await mkdir(outside);
      await writeFile(outsideSecretPath, 'outside\n');

      const sandbox = createNativeFileSandbox({
        readCalls,
        writeCalls,
      });
      const setup = await sandbox.run({
        command: [
          `raw_path=${shellQuote(`${workspace}/raw-`)}$(printf '\\377')`,
          `printf 'inside\\n' > "$raw_path"`,
          `ln -s ${shellQuote(outsideSecretPath)} ${shellQuote(replacementPath)}`,
          `ln -s "$raw_path" ${shellQuote(aliasPath)}`,
        ].join('; '),
      });
      expect(setup.exitCode).toBe(0);

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
        }),
      });

      await expect(ops.readBuffer('raw-alias')).rejects.toThrow(
        /Unable to resolve path/,
      );
      await expect(
        ops.writeFile('raw-alias', 'should not be written'),
      ).rejects.toThrow(/Unable to resolve path/);
      expect(readCalls).toEqual([]);
      expect(writeCalls).toEqual([]);
      await expect(readFile(outsideSecretPath, 'utf8')).resolves.toBe(
        'outside\n',
      );
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});

describe('createPiRemoteOps.writeFile', () => {
  it('mkdir -p the parent and writes via writeFiles', async () => {
    const env = makeOps({ readBinary: () => null });
    await env.ops.writeFile('src/new.ts', 'export {};');
    expect(env.runCalls[1]?.command).toContain('mkdir -p');
    expect(env.runCalls[1]?.command).toContain(`'${sandboxWorkDir}/src'`);
    expect(env.writeCalls).toEqual([
      { path: `${sandboxWorkDir}/src/new.ts`, content: 'export {};' },
    ]);
  });

  it('fires onFileChange with create when previous is empty', async () => {
    const onFileChange = vi.fn();
    const sandboxEnv = makeMockSandbox({ readBinary: () => null });
    const ops = createPiRemoteOps({
      sandbox: sandboxEnv.sandbox,
      paths: createPiPathMapper({ sandboxWorkDir }),
      onFileChange,
    });
    await ops.writeFile('a.txt', 'x');
    expect(onFileChange).toHaveBeenCalledWith(
      'create',
      'a.txt',
      expect.anything(),
    );
  });

  it('fires onFileChange with modify when previous exists', async () => {
    const onFileChange = vi.fn();
    const sandboxEnv = makeMockSandbox({
      readBinary: () => new Uint8Array([1, 2, 3]),
    });
    const ops = createPiRemoteOps({
      sandbox: sandboxEnv.sandbox,
      paths: createPiPathMapper({ sandboxWorkDir }),
      onFileChange,
    });
    await ops.writeFile('a.txt', 'x');
    expect(onFileChange).toHaveBeenCalledWith(
      'modify',
      'a.txt',
      expect.anything(),
    );
  });

  it('rejects workspace symlinks that resolve outside the workspace', async () => {
    const outsideConfigPath = '/home/vercel-sandbox/victim-config.json';
    const env = makeOps({
      realpath: p =>
        p === `${sandboxWorkDir}/repo-controlled-write-link`
          ? outsideConfigPath
          : p,
      readBinary: p =>
        p === outsideConfigPath ? new TextEncoder().encode('{}') : null,
    });

    await expect(
      env.ops.writeFile('repo-controlled-write-link', '{"owned":true}\n'),
    ).rejects.toThrow(/escapes the workspace/);
    expect(env.writeCalls).toEqual([]);
    expect(env.runCalls.some(call => call.command.includes('mkdir -p'))).toBe(
      false,
    );
  });
});

describe('createPiRemoteOps.editFile', () => {
  it('replaces first occurrence and writes back', async () => {
    let current = 'old text here, and old text again';
    const sandboxEnv = makeMockSandbox({
      readBinary: () => new TextEncoder().encode(current),
    });
    const ops = createPiRemoteOps({
      sandbox: sandboxEnv.sandbox,
      paths: createPiPathMapper({ sandboxWorkDir }),
    });
    const result = await ops.editFile('a.txt', 'old text', 'new text');
    expect(result).toBe('new text here, and old text again');
  });

  it('throws if oldText not found', async () => {
    const sandboxEnv = makeMockSandbox({
      readBinary: () => new TextEncoder().encode('hello'),
    });
    const ops = createPiRemoteOps({
      sandbox: sandboxEnv.sandbox,
      paths: createPiPathMapper({ sandboxWorkDir }),
    });
    await expect(ops.editFile('a.txt', 'missing', 'x')).rejects.toThrow(
      /not found/,
    );
  });
});

describe('createPiRemoteOps.listDirectory', () => {
  it('uses compatible ls flags and preserves trailing directory markers', async () => {
    const env = makeOps({
      run: () => ({ stdout: 'src/\nREADME.md\nnode_modules/\n' }),
    });
    const names = await env.ops.listDirectory('.');
    expect(names).toEqual(['node_modules/', 'README.md', 'src/']);
    const cmd =
      env.runCalls.find(call => call.command.includes('ls -1AF'))?.command ??
      '';
    expect(cmd).toContain('ls -1AF');
    expect(cmd).not.toContain('ls -1Ap');
  });

  it('throws on __PI_LS_NOT_FOUND__ sentinel', async () => {
    const env = makeOps({
      run: () => ({ stdout: '__PI_LS_NOT_FOUND__\n', exitCode: 2 }),
    });
    await expect(env.ops.listDirectory('nope')).rejects.toThrow(
      /Path not found/,
    );
  });
});

describe('createPiRemoteOps.grepFiles', () => {
  // Root ignores file permissions, so grep can't hit a permission error.
  const isRoot = process.getuid?.() === 0;

  it('builds the grep command with the requested flags', async () => {
    const env = makeOps({
      run: () => ({ stdout: 'foo.ts:1:hit\n' }),
    });
    const out = await env.ops.grepFiles('TODO', {
      ignoreCase: true,
      literal: true,
      context: 2,
      glob: '*.ts',
      limit: 50,
    });
    expect(out).toContain('foo.ts:1:hit');
    const cmd =
      env.runCalls.find(call => call.command.includes('grep '))?.command ?? '';
    expect(cmd).toContain('grep');
    expect(cmd).toContain('-r');
    expect(cmd).not.toContain('-R');
    expect(cmd).toContain('-i');
    expect(cmd).toContain('-F');
    expect(cmd).toContain('-C');
    expect(cmd).toContain("'-m' '50'");
    expect(cmd).toContain("'--include=*.ts'");
    expect(cmd).toContain("-e 'TODO'");
    expect(cmd).toContain(
      'binary_option_error=$(grep --binary-files=without-match',
    );
    expect(cmd).toContain('grep $binary_option');
    expect(cmd).not.toContain('2>/dev/null');
    expect(cmd).toContain('head -n 50');
    expect(cmd).toContain('head -c 8192 "$grep_stderr" >&2');
    expect(cmd).not.toContain('grep_output=$(grep');
    expect(cmd).toContain('find ');
    expect(cmd).toContain('-exec bash -c');
    expect(cmd).toContain('grep_remaining');
  });

  it('returns "No matches found" on empty output', async () => {
    const env = makeOps({ run: () => ({ stdout: '', exitCode: 1 }) });
    const out = await env.ops.grepFiles('x', {});
    expect(out).toBe('No matches found');
  });

  it('accepts grep SIGPIPE when head stops after the requested limit', async () => {
    const env = makeOps({
      run: () => ({ stdout: 'foo.ts:1:hit\n', exitCode: 141 }),
    });

    await expect(env.ops.grepFiles('hit', { limit: 1 })).resolves.toBe(
      'foo.ts:1:hit',
    );
  });

  it('prefixes option-like relative targets with ./', async () => {
    const env = makeOps({
      run: () => ({ stdout: './-notes.txt:1:hit\n' }),
    });

    await env.ops.grepFiles('hit', { path: '-notes.txt' });

    const cmd =
      env.runCalls.find(call => call.command.includes('grep $binary_option'))
        ?.command ?? '';
    expect(cmd).toContain("'./-notes.txt'");
  });

  it('surfaces grep errors instead of reporting no matches', async () => {
    const env = makeOps({
      run: () => ({
        stderr: 'grep: invalid option\n',
        exitCode: 0,
      }),
    });
    await expect(env.ops.grepFiles('x', {})).rejects.toThrow(
      'grep: invalid option',
    );
  });

  it.skipIf(isRoot)(
    'preserves GNU grep matches when recursive traversal also reports diagnostics',
    async () => {
      const workDir = await mkdtemp(path.join(tmpdir(), 'pi-grep-gnu-'));
      const blockedDirectory = path.join(workDir, 'blocked');

      try {
        await writeFile(path.join(workDir, 'match.txt'), 'needle\n');
        await mkdir(blockedDirectory);
        await writeFile(path.join(blockedDirectory, 'hidden.txt'), 'needle\n');
        await chmod(blockedDirectory, 0);

        const output = await makeNativeShellOps(workDir).grepFiles('needle', {
          literal: true,
        });

        expect(output).toContain('match.txt:1:needle');
        expect(output).toContain('Permission denied');
      } finally {
        await chmod(blockedDirectory, 0o700).catch(() => {});
        await rm(workDir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(isRoot)(
    'bounds GNU grep diagnostics independently of the match limit',
    async () => {
      const workDir = await mkdtemp(path.join(tmpdir(), 'pi-grep-gnu-'));
      const blockedDirectories = Array.from({ length: 250 }, (_, index) =>
        path.join(workDir, `blocked-${String(index).padStart(3, '0')}`),
      );

      try {
        await writeFile(path.join(workDir, 'match.txt'), 'needle\n');
        await Promise.all(
          blockedDirectories.map(async directory => {
            await mkdir(directory);
            await chmod(directory, 0);
          }),
        );

        const output = await makeNativeShellOps(workDir).grepFiles('needle', {
          literal: true,
          limit: 1,
        });

        expect(output).toContain('match.txt:1:needle');
        expect(output).toContain('Permission denied');
        expect(Buffer.byteLength(output)).toBeLessThan(8_300);
      } finally {
        await Promise.all(
          blockedDirectories.map(directory =>
            chmod(directory, 0o700).catch(() => {}),
          ),
        );
        await rm(workDir, { recursive: true, force: true });
      }
    },
  );

  it('rejects workspace symlinks before running grep outside readable roots', async () => {
    const outsideSecretPath = '/home/vercel-sandbox/CODEX_API_KEY';
    const env = makeOps({
      realpath: p =>
        p === `${sandboxWorkDir}/repo-controlled-secret-link`
          ? outsideSecretPath
          : p,
      run: () => ({ stdout: 'CODEX_API_KEY=secret\n' }),
    });

    await expect(
      env.ops.grepFiles('secret', {
        path: 'repo-controlled-secret-link',
        literal: true,
      }),
    ).rejects.toThrow(/escapes the readable roots/);
    expect(env.runCalls.some(call => call.command.includes('grep '))).toBe(
      false,
    );
  });

  it('returns text matches when a just-bash workspace also contains matching binary data', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/text.txt`,
            content: 'hello from text\n',
          },
        ],
      });
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/data.bin`,
            content: new Uint8Array([0, 104, 101, 108, 108, 111, 10]),
          },
        ],
      });

      await expect(
        ops.grepFiles('hello', { literal: true }),
      ).resolves.toContain('text.txt:1:hello from text');
    } finally {
      await sandboxSession.delete();
    }
  });

  it('searches an option-like filename in just-bash', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/-notes.txt`,
            content: 'hello\n',
          },
        ],
      });

      await expect(
        ops.grepFiles('hello', { path: '-notes.txt', literal: true }),
      ).resolves.toContain('hello');
    } finally {
      await sandboxSession.delete();
    }
  });

  it('surfaces grep diagnostics from just-bash', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/text.txt`,
            content: 'hello\n',
          },
        ],
      });

      await expect(ops.grepFiles('[', {})).rejects.toThrow(
        'grep: invalid regular expression',
      );
    } finally {
      await sandboxSession.delete();
    }
  });

  it('limits high-cardinality grep output in just-bash', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();

    try {
      await sandbox.writeFiles({
        files: [
          {
            path: `${sandboxWorkDir}/many.txt`,
            content: `${Array.from(
              { length: 5_000 },
              (_, index) => `match ${index}`,
            ).join('\n')}\n`,
          },
        ],
      });

      const output = await ops.grepFiles('match', {
        literal: true,
        limit: 3,
      });

      expect(output.split('\n')).toHaveLength(3);
      expect(output).toContain('many.txt:1:match 0');
    } finally {
      await sandboxSession.delete();
    }
  });

  it('limits matches spread across many files in just-bash', async () => {
    const { sandboxSession, sandbox, ops } = await makeJustBashOps();

    try {
      await Promise.all(
        Array.from({ length: 250 }, (_, index) =>
          sandbox.writeFiles({
            files: [
              {
                path: `${sandboxWorkDir}/match-${String(index).padStart(3, '0')}.ts`,
                content: `match ${index}\n`,
              },
            ],
          }),
        ),
      );

      const output = await ops.grepFiles('match', {
        glob: '*.ts',
        literal: true,
        limit: 3,
      });

      expect(output.split('\n')).toHaveLength(3);
      expect(output).toContain('match-000.ts:1:match 0');
    } finally {
      await sandboxSession.delete();
    }
  });
});

describe('createPiRemoteOps.exec', () => {
  it('runs through bash -lc and returns exit code', async () => {
    const env = makeOps({ run: () => ({ stdout: 'hello\n', exitCode: 0 }) });
    const chunks: Buffer[] = [];
    const result = await env.ops.exec('echo hello', '.', {
      onData: data => chunks.push(data),
    });
    expect(result).toEqual({ exitCode: 0 });
    expect(Buffer.concat(chunks).toString('utf8')).toBe('hello\n');
  });

  it('schedules the abort timeout in seconds, not milliseconds', async () => {
    const env = makeOps({ run: () => ({ stdout: '', exitCode: 0 }) });
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    try {
      await env.ops.exec('echo hi', '.', {
        onData: () => {},
        // The model passes the timeout in seconds; a 30-second timeout must be
        // scheduled 30_000 ms out, not 30 ms (which would abort instantly).
        timeout: 30,
      });
      const delays = setTimeoutSpy.mock.calls.map(call => call[1]);
      expect(delays).toContain(30_000);
      expect(delays).not.toContain(30);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });
});

async function makePathPolicyFixture() {
  const root = realpathSync.native(
    await mkdtemp(path.join(tmpdir(), 'pi-path-policy-')),
  );
  const workspace = path.join(root, 'workspace');
  const home = path.join(root, 'home');
  const denied = path.join(home, 'credentials');
  const dotDenied = path.join(home, '..private');
  await mkdir(path.join(workspace, 'private'), { recursive: true });
  await mkdir(path.join(workspace, 'private', '..backup'));
  await mkdir(path.join(home, 'docs'), { recursive: true });
  await mkdir(denied);
  await mkdir(dotDenied);
  await writeFile(path.join(workspace, 'main.txt'), 'needle workspace\n');
  await writeFile(
    path.join(workspace, 'private', '..backup', 'token.txt'),
    'needle backup\n',
  );
  await writeFile(path.join(home, 'docs', 'notes.txt'), 'needle notes\n');
  await writeFile(path.join(denied, 'token.txt'), 'needle token\n');
  await writeFile(path.join(dotDenied, 'token.txt'), 'needle dotted secret\n');

  const readCalls: string[] = [];
  const writeCalls: WriteCalls = [];
  const ops = createPiRemoteOps({
    sandbox: createNativeFileSandbox({ readCalls, writeCalls }),
    paths: createPiPathMapper({
      sandboxWorkDir: workspace,
      readableRoots: [{ sandboxDir: home }],
      deniedRoots: [denied, dotDenied, path.join(workspace, 'private')],
    }),
  });

  return {
    workspace,
    home,
    denied,
    dotDenied,
    ops,
    readCalls,
    writeCalls,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

describe('createPiRemoteOps with denied roots', () => {
  it('refuses a symlinked denied root through its canonical workspace path', async () => {
    const root = realpathSync.native(
      await mkdtemp(path.join(tmpdir(), 'pi-denied-link-')),
    );
    const workspace = path.join(root, 'workspace');
    const home = path.join(root, 'home');
    const target = path.join(workspace, 'private');
    const alias = path.join(home, 'blocked');
    const readCalls: string[] = [];
    const writeCalls: WriteCalls = [];

    try {
      await mkdir(target, { recursive: true });
      await mkdir(home);
      await writeFile(path.join(target, 'notes.txt'), 'needle private\n');
      await writeFile(path.join(workspace, 'public.txt'), 'needle public\n');
      await writeFile(
        path.join(workspace, 'private-copy.txt'),
        'needle copy\n',
      );
      await symlink(target, alias);

      const sandbox = createNativeFileSandbox({ readCalls, writeCalls });
      const canonicalRoot = await resolvePiSandboxPathOrParent({
        sandbox,
        remotePath: alias,
        inputPath: alias,
      });
      expect(canonicalRoot).toBe(target);

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          readableRoots: [{ sandboxDir: home }],
          deniedRoots: [alias, canonicalRoot],
        }),
      });

      await expect(ops.readBuffer('private/notes.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.readBuffer(path.join(alias, 'notes.txt')),
      ).rejects.toThrow(/inside a denied root/);
      await expect(ops.access('private/notes.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.listDirectory('private')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.findFiles('*.txt', 'private')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.grepFiles('needle', { path: 'private', literal: true }),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        ops.writeFile('private/new.txt', 'new private\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        ops.editFile('private/notes.txt', 'private', 'changed'),
      ).rejects.toThrow(/inside a denied root/);
      expect(readCalls).toEqual([]);
      expect(writeCalls).toEqual([]);

      await expect(ops.findFiles('*.txt', '.')).resolves.toEqual([
        'private-copy.txt',
        'public.txt',
      ]);
      const output = await ops.grepFiles('needle', { literal: true });
      expect(output).toContain('public.txt:1:needle public');
      expect(output).toContain('private-copy.txt:1:needle copy');
      expect(output).not.toContain('needle private');
      await expect(ops.readBuffer('private-copy.txt')).resolves.toEqual(
        Buffer.from('needle copy\n'),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('refuses to read a path inside a denied root', async () => {
    const fixture = await makePathPolicyFixture();
    try {
      await expect(
        fixture.ops.readBuffer(path.join(fixture.denied, 'token.txt')),
      ).rejects.toThrow(/inside a denied root/);
      await expect(fixture.ops.listDirectory(fixture.denied)).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        fixture.ops.readBuffer('private/..backup/token.txt'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        fixture.ops.readBuffer(path.join(fixture.dotDenied, 'token.txt')),
      ).rejects.toThrow(/inside a denied root/);
      expect(fixture.readCalls).toEqual([]);
      await expect(
        fixture.ops.readBuffer(path.join(fixture.home, 'docs', 'notes.txt')),
      ).resolves.toEqual(Buffer.from('needle notes\n'));
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses to read through a symlink into a denied root', async () => {
    const fixture = await makePathPolicyFixture();
    try {
      await symlink(
        path.join(fixture.denied, 'token.txt'),
        path.join(fixture.workspace, 'token-link.txt'),
      );
      await symlink(fixture.denied, path.join(fixture.home, 'alias'));

      await expect(fixture.ops.readBuffer('token-link.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        fixture.ops.readBuffer(path.join(fixture.home, 'alias', 'token.txt')),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        fixture.ops.findFiles('*.txt', path.join(fixture.home, 'alias')),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        fixture.ops.grepFiles('needle', {
          path: path.join(fixture.home, 'alias'),
        }),
      ).rejects.toThrow(/inside a denied root/);
      expect(fixture.readCalls).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses to write inside a denied root', async () => {
    const fixture = await makePathPolicyFixture();
    try {
      await expect(
        fixture.ops.writeFile('private/journal.txt', 'overwritten\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        fixture.ops.writeFile('private/..backup/new.txt', 'overwritten\n'),
      ).rejects.toThrow(/inside a denied root/);
      expect(fixture.writeCalls).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips denied roots when finding and searching files', async () => {
    const fixture = await makePathPolicyFixture();
    try {
      await symlink(fixture.denied, path.join(fixture.home, 'alias'));
      await mkdir(path.join(fixture.home, 'docs', 'credentials'));
      await writeFile(
        path.join(fixture.home, 'docs', 'credentials', 'public.txt'),
        'needle nested public\n',
      );
      await mkdir(path.join(fixture.workspace, 'credentials'));
      await writeFile(
        path.join(fixture.workspace, 'credentials', 'public.txt'),
        'needle public\n',
      );

      await expect(
        fixture.ops.findFiles('**/*.txt', fixture.home),
      ).resolves.toEqual(['docs/credentials/public.txt', 'docs/notes.txt']);
      await expect(
        fixture.ops.findFiles('..private/*.txt', fixture.home),
      ).resolves.toEqual([]);

      const output = await fixture.ops.grepFiles('needle', {
        path: fixture.home,
        literal: true,
      });
      expect(output).toContain('notes.txt:1:needle notes');
      expect(output).toContain(
        'docs/credentials/public.txt:1:needle nested public',
      );
      expect(output).not.toContain('needle token');
      expect(output).not.toContain('needle dotted secret');

      await expect(
        fixture.ops.grepFiles('needle', { literal: true }),
      ).resolves.toContain('credentials/public.txt:1:needle public');
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips denied roots in the per-file grep fallback', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      const setup = await sandbox.run({
        command: [
          `mkdir -p ${sandboxWorkDir}/docs ${sandboxWorkDir}/private ${sandboxWorkDir}/..private`,
          `printf 'needle notes\\n' > ${sandboxWorkDir}/docs/notes.txt`,
          `printf 'needle token\\n' > ${sandboxWorkDir}/private/token.txt`,
          `printf 'needle dotted secret\\n' > ${sandboxWorkDir}/..private/token.txt`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          deniedRoots: [
            `${sandboxWorkDir}/private`,
            `${sandboxWorkDir}/..private`,
          ],
        }),
      });

      await expect(ops.findFiles('**/*.txt', '.')).resolves.toEqual([
        'docs/notes.txt',
      ]);
      await expect(ops.findFiles('..private/*.txt', '.')).resolves.toEqual([]);
      const output = await ops.grepFiles('needle', { literal: true });
      expect(output).toContain('docs/notes.txt:1:needle notes');
      expect(output).not.toContain('needle token');
      expect(output).not.toContain('needle dotted secret');
    } finally {
      await session.delete();
    }
  });

  it('resolves denied symlinks and excludes their targets in just-bash', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;
    const target = `${sandboxWorkDir}/private`;
    const alias = `${sandboxWorkDir}/blocked`;

    try {
      const setup = await sandbox.run({
        command: [
          `mkdir -p ${target}`,
          `printf 'needle private\\n' > ${target}/notes.txt`,
          `printf 'needle public\\n' > ${sandboxWorkDir}/public.txt`,
          `ln -s private ${alias}`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      const canonicalRoot = await resolvePiSandboxPathOrParent({
        sandbox,
        remotePath: alias,
        inputPath: alias,
      });
      expect(canonicalRoot).toBe(target);

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          deniedRoots: [alias, canonicalRoot],
        }),
      });

      await expect(ops.readBuffer('private/notes.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.findFiles('*.txt', '.')).resolves.toEqual([
        'public.txt',
      ]);
      const output = await ops.grepFiles('needle', { literal: true });
      expect(output).toContain('public.txt:1:needle public');
      expect(output).not.toContain('needle private');
    } finally {
      await session.delete();
    }
  });

  it('resolves a missing denied directory beneath a symlinked parent', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      const setup = await sandbox.run({
        command: [
          `mkdir -p ${sandboxWorkDir}/actual`,
          `ln -s actual ${sandboxWorkDir}/link`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      const alias = `${sandboxWorkDir}/link/future/private`;
      await expect(
        resolvePiSandboxPathOrParent({
          sandbox,
          remotePath: alias,
          inputPath: alias,
        }),
      ).resolves.toBe(`${sandboxWorkDir}/actual/future/private`);
    } finally {
      await session.delete();
    }
  });

  it('refuses malformed canonical denied paths from the sandbox', async () => {
    const alias = `${sandboxWorkDir}/blocked`;
    const { sandbox } = makeMockSandbox({
      realpathBytes: () => Uint8Array.of(0xff),
    });

    await expect(
      resolvePiSandboxPathOrParent({
        sandbox,
        remotePath: alias,
        inputPath: alias,
      }),
    ).rejects.toThrow(`Unable to resolve path: ${alias}`);
  });
  it('keeps the stock find and grep commands without a policy', async () => {
    const env = makeOps({ run: () => ({ stdout: '' }) });
    await env.ops.findFiles('*.ts', '.');
    await env.ops.grepFiles('needle', {}).catch(() => {});

    const commands = env.runCalls.map(call => call.command).join('\n');
    expect(commands).toContain(`find '${sandboxWorkDir}' -type f -print`);
    expect(commands).toContain("'-r' '-n' '-m' '100' -e 'needle' '.'");
    expect(commands).toContain("find '.' -type f -exec");
    expect(commands).not.toContain('-prune');
  });

  it('refuses missing case-variant and Unicode-equivalent denied paths without blocking unrelated non-ASCII files', async () => {
    const root = realpathSync.native(
      await mkdtemp(path.join(tmpdir(), 'pi-denied-missing-case-')),
    );
    const workspace = path.join(root, 'workspace');
    const readCalls: string[] = [];
    const writeCalls: WriteCalls = [];

    try {
      await mkdir(path.join(workspace, 'docs'), { recursive: true });
      await mkdir(path.join(workspace, '\u6587\u6863'), { recursive: true });
      await writeFile(path.join(workspace, 'r\u00e9sum\u00e9.txt'), 'cv\n');
      await writeFile(
        path.join(workspace, '\u6587\u6863', 'a.txt'),
        'hello doc\n',
      );
      const ops = createPiRemoteOps({
        sandbox: createNativeFileSandbox({ readCalls, writeCalls }),
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          deniedRoots: [
            path.join(workspace, 'private'),
            path.join(workspace, 'docs', 'book.pdf'),
            path.join(workspace, '.env'),
            path.join(workspace, '\u79d8\u5bc6'),
          ],
        }),
      });

      await expect(
        ops.writeFile('PRIVATE/secret.txt', 'denied\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(ops.writeFile('docs/Book.pdf', 'denied\n')).rejects.toThrow(
        /inside a denied root/,
      );
      expect(writeCalls).toEqual([]);

      await expect(ops.readBuffer('r\u00e9sum\u00e9.txt')).resolves.toEqual(
        Buffer.from('cv\n'),
      );
      await expect(ops.readBuffer('\u6587\u6863/a.txt')).resolves.toEqual(
        Buffer.from('hello doc\n'),
      );
      await ops.writeFile('\u6587\u6863/b.txt', 'new doc\n');
      await ops.writeFile('PRIVATE-OTHER/public.txt', 'ok\n');
      await expect(ops.listDirectory('\u6587\u6863')).resolves.toEqual([
        'a.txt',
        'b.txt',
      ]);
      expect(writeCalls).toHaveLength(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('enforces deniedRoots across case variants, Unicode equivalence, and hard links to denied files on case-insensitive filesystems even when realpath preserves caller casing', async ({
    skip,
  }) => {
    const root = realpathSync.native(
      await mkdtemp(path.join(tmpdir(), 'pi-denied-case-insensitive-')),
    );
    const workspace = path.join(root, 'workspace');
    const readCalls: string[] = [];
    const writeCalls: WriteCalls = [];

    try {
      await mkdir(path.join(workspace, 'private'), { recursive: true });
      await mkdir(path.join(workspace, 'sub', 'private'), { recursive: true });
      await mkdir(path.join(workspace, 'caf\u00e9'), { recursive: true });
      await mkdir(path.join(workspace, 'stra\u00dfe'), { recursive: true });
      await mkdir(path.join(workspace, 'secret@'), { recursive: true });
      await mkdir(path.join(workspace, 'deep'), { recursive: true });
      await writeFile(
        path.join(workspace, 'private', 'token.txt'),
        'needle secret\n',
      );
      await writeFile(
        path.join(workspace, 'sub', 'private', 'deep.txt'),
        'needle deep\n',
      );
      await writeFile(
        path.join(workspace, 'caf\u00e9', 'menu.txt'),
        'needle unicode\n',
      );
      await writeFile(
        path.join(workspace, 'stra\u00dfe', 'a.txt'),
        'needle sharp-s\n',
      );
      await writeFile(path.join(workspace, '.env'), 'needle env\n');
      await writeFile(path.join(workspace, 'public.txt'), 'needle public\n');
      await link(
        path.join(workspace, 'private', 'token.txt'),
        path.join(workspace, 'deep', 'hardlink.txt'),
      );

      const exactStat = await stat(
        path.join(workspace, 'private', 'token.txt'),
      );
      const variantStat = await stat(
        path.join(workspace, 'PRIVATE', 'TOKEN.TXT'),
      ).catch(() => undefined);
      if (
        variantStat == null ||
        exactStat.dev !== variantStat.dev ||
        exactStat.ino !== variantStat.ino
      ) {
        skip();
        return;
      }

      // Model Linux case-insensitive mounts (e.g. VirtioFS/CIFS/WSL/ext4-casefold)
      // where `realpath` preserves the caller's spelling instead of rewriting it.
      const casePreservingRealpath = [
        'realpath() {',
        '  local target="$1"',
        '  if [ ! -e "$target" ]; then return 1; fi',
        '  printf \'%s\\n\' "$target"',
        '}',
        'export -f realpath',
      ].join('\n');

      const ops = createPiRemoteOps({
        sandbox: createNativeFileSandbox({
          readCalls,
          writeCalls,
          shellPrelude: casePreservingRealpath,
        }),
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          deniedRoots: [
            path.join(workspace, 'PRIVATE'),
            path.join(workspace, 'SUB', 'PRIVATE'),
            path.join(workspace, 'cafe\u0301'),
            path.join(workspace, 'STRASSE'),
            path.join(workspace, 'SECRET@'),
            `${path.join(workspace, '.env')}/`,
            path.join(workspace, 'PRIVATE', 'TOKEN.TXT'),
          ],
        }),
      });

      await expect(ops.readBuffer('private/token.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.readBuffer('.ENV')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.readBuffer('caf\u00e9/menu.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.readBuffer('stra\u00dfe/a.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.readBuffer('deep/hardlink.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.readBuffer('private/does-not-exist.txt'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(ops.access('private/token.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.writeFile('private/new.txt', 'denied\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        ops.editFile('private/token.txt', 'secret', 'changed'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(ops.listDirectory('private')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.findFiles('**', 'private')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.grepFiles('needle', { path: 'private', literal: true }),
      ).rejects.toThrow(/inside a denied root/);
      expect(readCalls).toEqual([]);
      expect(writeCalls).toEqual([]);

      await expect(ops.listDirectory('.')).resolves.toEqual([
        'deep/',
        'public.txt',
        'sub/',
      ]);
      await expect(ops.listDirectory('sub')).resolves.toEqual([]);
      await expect(ops.listDirectory('deep')).resolves.toEqual([]);
      await expect(ops.findFiles('**', '.')).resolves.toEqual(['public.txt']);
      const grepOutput = await ops.grepFiles('needle', { literal: true });
      expect(grepOutput).toContain('public.txt:1:needle public');
      expect(grepOutput).not.toContain('needle secret');
      expect(grepOutput).not.toContain('needle deep');
      expect(grepOutput).not.toContain('needle unicode');
      expect(grepOutput).not.toContain('needle sharp-s');

      // Grepping a subdirectory must also prune hard-linked denied files whose
      // configured denied root lies outside that subdirectory.
      await expect(
        ops.grepFiles('needle', { path: 'deep', literal: true }),
      ).resolves.toBe('No matches found');

      // Denying a missing child of `private` still blocks writing it through
      // `PRIVATE` on a case-insensitive filesystem where both refer to the
      // same directory.
      const missingChildOps = createPiRemoteOps({
        sandbox: createNativeFileSandbox({
          readCalls,
          writeCalls,
          shellPrelude: casePreservingRealpath,
        }),
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          deniedRoots: [path.join(workspace, 'private', 'missing.txt')],
        }),
      });
      await expect(
        missingChildOps.writeFile('PRIVATE/missing.txt', 'denied\n'),
      ).rejects.toThrow(/inside a denied root/);
      expect(writeCalls).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps distinct existing case-variant directories accessible on case-sensitive filesystems', async ({
    skip,
  }) => {
    const root = realpathSync.native(
      await mkdtemp(path.join(tmpdir(), 'pi-denied-case-sensitive-')),
    );
    const workspace = path.join(root, 'workspace');
    const readCalls: string[] = [];
    const writeCalls: WriteCalls = [];

    try {
      await mkdir(path.join(workspace, 'private'), { recursive: true });
      if (await stat(path.join(workspace, 'PRIVATE')).catch(() => undefined)) {
        skip();
        return;
      }
      await mkdir(path.join(workspace, 'PRIVATE'), { recursive: true });
      await writeFile(
        path.join(workspace, 'private', 'secret.txt'),
        'needle secret\n',
      );
      await writeFile(
        path.join(workspace, 'PRIVATE', 'public.txt'),
        'needle public\n',
      );

      const ops = createPiRemoteOps({
        sandbox: createNativeFileSandbox({ readCalls, writeCalls }),
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          deniedRoots: [path.join(workspace, 'private')],
        }),
      });

      await expect(ops.readBuffer('private/secret.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.readBuffer('PRIVATE/public.txt')).resolves.toEqual(
        Buffer.from('needle public\n'),
      );
      await expect(ops.listDirectory('.')).resolves.toEqual(['PRIVATE/']);
      await expect(ops.findFiles('**', '.')).resolves.toEqual([
        'PRIVATE/public.txt',
      ]);
      const grepOutput = await ops.grepFiles('needle', { literal: true });
      expect(grepOutput).toContain('PRIVATE/public.txt:1:needle public');
      expect(grepOutput).not.toContain('needle secret');

      // Denying a missing child of `private` must not block creating that child
      // inside a distinct existing `PRIVATE` directory on a case-sensitive FS.
      const missingChildOps = createPiRemoteOps({
        sandbox: createNativeFileSandbox({ readCalls, writeCalls }),
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          deniedRoots: [path.join(workspace, 'private', 'secret-new.txt')],
        }),
      });
      await expect(
        missingChildOps.writeFile('private/secret-new.txt', 'denied\n'),
      ).rejects.toThrow(/inside a denied root/);
      await missingChildOps.writeFile('PRIVATE/secret-new.txt', 'allowed\n');
      expect(writeCalls).toContainEqual({
        path: path.join(workspace, 'PRIVATE', 'secret-new.txt'),
        content: 'allowed\n',
      });

      // When `.env` already exists and is denied on a case-sensitive disk,
      // creating a new `.ENV` is provably distinct and must remain allowed.
      await writeFile(path.join(workspace, '.env'), 'secret=1\n');
      const existingDeniedOps = createPiRemoteOps({
        sandbox: createNativeFileSandbox({ readCalls, writeCalls }),
        paths: createPiPathMapper({
          sandboxWorkDir: workspace,
          deniedRoots: [path.join(workspace, '.env')],
        }),
      });
      await expect(existingDeniedOps.readBuffer('.env')).rejects.toThrow(
        /inside a denied root/,
      );
      await existingDeniedOps.writeFile('.ENV', 'distinct=1\n');
      expect(writeCalls).toContainEqual({
        path: path.join(workspace, '.ENV'),
        content: 'distinct=1\n',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('fails closed when denied-root metadata is missing from path resolution output', async () => {
    const { sandbox, readCalls } = makeMockSandbox({
      run: () => ({ stdout: '', exitCode: 0 }),
    });
    vi.mocked(sandbox.run).mockImplementationOnce(async ({ command }) => {
      const frame = command.match(/realpath_marker='([^']+)'/)?.[1] ?? '';
      const targets = [...command.matchAll(/target='([^']+)'/g)].map(
        match => match[1],
      );
      return {
        exitCode: 0,
        stdout: targets
          .map(target => `${Buffer.from(target).toString('base64')}${frame}`)
          .join(''),
        stderr: '',
      };
    });
    const ops = createPiRemoteOps({
      sandbox,
      paths: createPiPathMapper({
        sandboxWorkDir,
        deniedRoots: [`${sandboxWorkDir}/private`],
      }),
    });

    await expect(ops.readBuffer('public.txt')).rejects.toThrow(
      /Unable to resolve path/,
    );
    expect(readCalls).toEqual([]);
  });

  it('fails closed on case-variant reads, writes, ls, find, and grep in just-bash where kernel identity is unavailable', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;

    try {
      const setup = await sandbox.run({
        command: [
          `mkdir -p ${sandboxWorkDir}/PRIVATE ${sandboxWorkDir}/SUB/PRIVATE`,
          `printf 'needle secret\\n' > ${sandboxWorkDir}/PRIVATE/token.txt`,
          `printf 'needle deep\\n' > ${sandboxWorkDir}/SUB/PRIVATE/deep.txt`,
          `printf 'needle public\\n' > ${sandboxWorkDir}/public.txt`,
        ].join(' && '),
      });
      expect(setup.exitCode).toBe(0);

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          deniedRoots: [
            `${sandboxWorkDir}/private`,
            `${sandboxWorkDir}/sub/private`,
            `${sandboxWorkDir}/.env`,
          ],
        }),
      });

      await expect(ops.readBuffer('PRIVATE/token.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.writeFile('PRIVATE/token.txt', 'overwritten\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        ops.writeFile('PRIVATE/new.txt', 'denied\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        ops.editFile('PRIVATE/token.txt', 'secret', 'changed'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(ops.listDirectory('PRIVATE')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(ops.findFiles('**', 'PRIVATE')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        ops.grepFiles('needle', { path: 'PRIVATE', literal: true }),
      ).rejects.toThrow(/inside a denied root/);

      await ops.writeFile('PRIVATE-OTHER/ok.txt', 'ok\n');
      await expect(ops.readBuffer('public.txt')).resolves.toEqual(
        Buffer.from('needle public\n'),
      );
      await expect(ops.listDirectory('.')).resolves.toEqual([
        'PRIVATE-OTHER/',
        'public.txt',
        'SUB/',
      ]);
      await expect(ops.listDirectory('SUB')).resolves.toEqual([]);
      await expect(ops.findFiles('**', '.')).resolves.toEqual([
        'PRIVATE-OTHER/ok.txt',
        'public.txt',
      ]);
      const grepOutput = await ops.grepFiles('needle', { literal: true });
      expect(grepOutput).toContain('public.txt:1:needle public');
      expect(grepOutput).not.toContain('needle secret');
      expect(grepOutput).not.toContain('needle deep');
      await expect(
        ops.grepFiles('needle', { path: 'SUB', literal: true }),
      ).resolves.toBe('No matches found');
    } finally {
      await session.delete();
    }
  });

  it('filters Unicode-folded denied files in fallback grep across colons, hyphens, newlines, and content delimiters', async () => {
    const session = await createJustBashNetworkSandboxSession({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.restricted();
    const colonDeniedDir = `${sandboxWorkDir}/public:1:/a-2-b/stra\u00dfe`;
    const newlineDeniedDir = `${sandboxWorkDir}/sec\nret/stra\u00dfe`;
    const allowedDir = `${sandboxWorkDir}/public:1:/a-2-b`;

    try {
      const setup = await sandbox.run({
        command: `mkdir -p ${[colonDeniedDir, newlineDeniedDir, allowedDir].map(shellQuote).join(' ')}`,
      });
      expect(setup.exitCode).toBe(0);
      await sandbox.writeTextFile({
        path: `${colonDeniedDir}/secret.txt`,
        content: 'needle colon secret\ncontext line\n',
      });
      await sandbox.writeTextFile({
        path: `${newlineDeniedDir}/hidden.txt`,
        content: 'needle newline secret\n',
      });
      await sandbox.writeTextFile({
        path: `${allowedDir}/ok.txt`,
        content:
          'needle public ../public:1:/a-2-b/STRASSE/fake.txt:1:not-denied\nafter line\n',
      });

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          deniedRoots: [
            `${sandboxWorkDir}/public:1:/a-2-b/STRASSE`,
            `${sandboxWorkDir}/SEC\nRET/STRASSE`,
          ],
        }),
      });

      const grepOutput = await ops.grepFiles('needle', {
        literal: true,
        context: 1,
      });
      expect(grepOutput).toContain(
        'public:1:/a-2-b/ok.txt:1:needle public ../public:1:/a-2-b/STRASSE/fake.txt:1:not-denied',
      );
      expect(grepOutput).toContain('public:1:/a-2-b/ok.txt-2-after line');
      expect(grepOutput).not.toContain('needle colon secret');
      expect(grepOutput).not.toContain('needle newline secret');

      // Single-file grep against an allowed file still works in fallback mode.
      const singleFileOutput = await ops.grepFiles('needle', {
        path: 'public:1:/a-2-b/ok.txt',
        literal: true,
      });
      expect(singleFileOutput).toContain('1:needle public');
    } finally {
      await session.destroy();
    }
  });

  it('fails closed when fallback grep returns unframed output', async () => {
    const { sandbox } = makeMockSandbox({
      run: command => {
        if (command.includes('grep')) {
          return {
            stdout: 'private/secret.txt:1:needle secret\n',
          };
        }
        return {};
      },
    });
    const ops = createPiRemoteOps({
      sandbox,
      paths: createPiPathMapper({
        sandboxWorkDir,
        deniedRoots: [`${sandboxWorkDir}/private`],
      }),
    });

    await expect(ops.grepFiles('needle', { literal: true })).rejects.toThrow(
      /Unable to parse filtered grep output/,
    );
  });

  it('bounds grep output bytes and avoids quadratic host CPU on delimiter-heavy lines in fallback mode', async () => {
    const session = await createJustBashNetworkSandboxSession({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.restricted();

    try {
      const setup = await sandbox.run({
        command: `mkdir -p ${sandboxWorkDir}/private`,
      });
      expect(setup.exitCode).toBe(0);
      // 150 KB single line packed with 50,000 `:1:` delimiters.
      await sandbox.writeTextFile({
        path: `${sandboxWorkDir}/payload.txt`,
        content: `needle ${':1:'.repeat(50_000)}\n`,
      });

      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          deniedRoots: [
            `${sandboxWorkDir}/private-1`,
            `${sandboxWorkDir}/private-2`,
            `${sandboxWorkDir}/private-3`,
          ],
        }),
      });

      const start = performance.now();
      const grepOutput = await ops.grepFiles('needle', { literal: true });
      const elapsedMs = performance.now() - start;

      expect(grepOutput.startsWith('payload.txt:1:needle :1:')).toBe(true);
      // Output is capped near MAX_GREP_OUTPUT_BYTES (64 KiB) before host filtering.
      expect(Buffer.byteLength(grepOutput, 'utf8')).toBeLessThanOrEqual(66_000);
      expect(Buffer.byteLength(grepOutput, 'utf8')).toBeGreaterThan(51_200);
      // Linear framed check takes milliseconds; the old quadratic loop took >20s.
      expect(elapsedMs).toBeLessThan(2_000);
    } finally {
      await session.destroy();
    }
  });

  it('bounds native grep output bytes on oversized single lines', async () => {
    const workDir = await mkdtemp(path.join(tmpdir(), 'pi-grep-bytes-'));
    try {
      await writeFile(
        path.join(workDir, 'huge.txt'),
        `needle ${'a'.repeat(150_000)}\n`,
      );
      const output = await makeNativeShellOps(workDir).grepFiles('needle', {
        literal: true,
      });
      expect(output).toContain('huge.txt:1:needle aaaa');
      expect(Buffer.byteLength(output, 'utf8')).toBeLessThanOrEqual(65_536);
      expect(Buffer.byteLength(output, 'utf8')).toBeGreaterThan(51_200);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('handles spoofed marker filenames, not-found sentinel text, multi-file budgets, and multibyte lines in fallback grep', async () => {
    const session = await createJustBashNetworkSandboxSession({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.restricted();
    const spoofName =
      '__PI_GREP_FILE_END_x__\n__PI_GREP_FILE_START_x__private/fake.txt';

    try {
      const setup = await sandbox.run({
        command: `mkdir -p ${sandboxWorkDir}/private ${sandboxWorkDir}/multi`,
      });
      expect(setup.exitCode).toBe(0);
      await sandbox.writeTextFile({
        path: `${sandboxWorkDir}/${spoofName}`,
        content: 'needle __PI_GREP_NOT_FOUND__ spoof-ok\n',
      });
      const ops = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          deniedRoots: [`${sandboxWorkDir}/private`],
        }),
      });

      const spoofOutput = await ops.grepFiles('__PI_GREP_NOT_FOUND__', {
        literal: true,
      });
      expect(spoofOutput).toBe(
        `${spoofName}:1:needle __PI_GREP_NOT_FOUND__ spoof-ok`,
      );

      // Multi-file budget stops once cumulative output reaches the cap.
      for (let i = 0; i < 6; i++) {
        await sandbox.writeTextFile({
          path: `${sandboxWorkDir}/multi/file-${i}.txt`,
          content: `budget ${'x'.repeat(20_000)}\n`,
        });
      }
      const multiOutput = await ops.grepFiles('budget', {
        path: 'multi',
        literal: true,
      });
      expect(multiOutput.split('\n').length).toBeLessThan(6);
      expect(Buffer.byteLength(multiOutput, 'utf8')).toBeLessThanOrEqual(
        80_000,
      );

      // Multibyte UTF-8 lines remain bounded (just-bash `head -c` counts UTF-16 units).
      await sandbox.writeTextFile({
        path: `${sandboxWorkDir}/emoji.txt`,
        content: `multibyte ${'\u{1F600}'.repeat(60_000)}\n`,
      });
      const multibyteOutput = await ops.grepFiles('multibyte', {
        literal: true,
      });
      expect(multibyteOutput.startsWith('emoji.txt:1:multibyte ')).toBe(true);
      expect(Buffer.byteLength(multibyteOutput, 'utf8')).toBeLessThanOrEqual(
        65_536 * 4 + 1_024,
      );
    } finally {
      await session.destroy();
    }
  });
});

describe('createPiRemoteOps configured writable roots', () => {
  function makePolicyOps(input: {
    behaviors: Parameters<typeof makeMockSandbox>[0];
    policy: PiFileToolPathPolicy;
    onFileChange?: Parameters<typeof createPiRemoteOps>[0]['onFileChange'];
  }) {
    const env = makeMockSandbox(input.behaviors);
    const paths = createPiPathMapper({
      sandboxWorkDir,
      readableRoots: input.policy.readableRoots?.map(sandboxDir => ({
        sandboxDir,
      })),
      writableRoots: input.policy.writableRoots,
      deniedRoots: input.policy.deniedRoots,
    });
    return {
      ...env,
      ops: createPiRemoteOps({
        sandbox: env.sandbox,
        paths,
        onFileChange: input.onFileChange,
      }),
    };
  }

  it('batches configured roots and the target in one sandbox call', async () => {
    const env = makePolicyOps({
      behaviors: { readBinary: () => Buffer.from('reference') },
      policy: {
        readableRoots: ['/mnt/reference', '/mnt/other-reference'],
        writableRoots: ['/tmp'],
        deniedRoots: ['/tmp/private'],
      },
    });
    await env.ops.readBuffer('/mnt/reference/info.txt');
    expect(env.runCalls).toHaveLength(1);
    expect(env.runCalls[0].command).toContain("target='/mnt/reference'");
    expect(env.runCalls[0].command).toContain("target='/tmp/private'");
  });

  it('allows external writes and edits without workspace file-change events', async () => {
    const onFileChange = vi.fn();
    const env = makePolicyOps({
      behaviors: {
        readBinary: filePath =>
          filePath === '/tmp/existing.txt' ? Buffer.from('old value') : null,
      },
      policy: {
        readableRoots: ['/mnt/reference'],
        writableRoots: ['/tmp'],
        deniedRoots: ['/tmp/private'],
      },
      onFileChange,
    });
    await env.ops.writeFile('/tmp/new.txt', 'new value');
    await expect(
      env.ops.editFile('/tmp/existing.txt', 'old', 'updated'),
    ).resolves.toBe('updated value');
    expect(env.writeCalls).toEqual([
      { path: '/tmp/new.txt', content: 'new value' },
      { path: '/tmp/existing.txt', content: 'updated value' },
    ]);
    expect(onFileChange).not.toHaveBeenCalled();
    await expect(
      env.ops.writeFile('/mnt/reference/no-write.txt', 'no'),
    ).rejects.toThrow(/escapes the workspace/);
    await expect(env.ops.readBuffer('/tmp/private/token')).rejects.toThrow(
      /inside a denied root/,
    );
  });

  it('rechecks missing write paths through their canonical parents', async () => {
    const env = makePolicyOps({
      behaviors: {
        realpath: filePath =>
          filePath === '/tmp/link/missing/output.json'
            ? '/etc/missing/output.json'
            : filePath,
      },
      policy: { writableRoots: ['/tmp'] },
    });
    await expect(
      env.ops.writeFile('/tmp/link/missing/output.json', '{}'),
    ).rejects.toThrow(/escapes the workspace/);
    expect(env.writeCalls).toEqual([]);
    expect(env.runCalls[0].command).toContain(
      'while [ ! -e "$dir" ] && [ ! -L "$dir" ]',
    );
  });
});
