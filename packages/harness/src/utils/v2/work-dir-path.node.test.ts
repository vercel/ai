import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { readWorkDirInstructions } from './read-work-dir-instructions';
import { readWorkDirSkills } from './read-work-dir-skills';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];
const skillSource =
  '---\nname: example\ndescription: Example skill\n---\nInstructions';

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map(path => rm(path, { recursive: true, force: true })),
  );
});

async function setup(options: {
  resolver: 'realpath' | 'readlink';
  workDirName?: string;
}) {
  const root = await mkdtemp(join(tmpdir(), 'harness-work-dir-path-'));
  tempDirs.push(root);
  const workDir = join(root, options.workDirName ?? 'work');
  const bin = join(root, 'bin');
  await mkdir(workDir);
  await mkdir(bin);
  // An isolated PATH exercises both real resolvers without relying on mocks
  // of shell command substitution or canonicalization.
  for (const command of [
    'sh',
    'head',
    'wc',
    'base64',
    'tr',
    options.resolver,
  ]) {
    const { stdout } = await execFileAsync('/bin/sh', [
      '-c',
      'command -v "$1"',
      '--',
      command,
    ]);
    await symlink(stdout.trim(), join(bin, command));
  }
  const outside = join(root, 'private.txt');
  await writeFile(outside, 'OUTSIDE_SECRET');
  const run: SandboxSession['run'] = async ({ command, abortSignal }) => {
    const { stdout, stderr } = await execFileAsync('/bin/sh', ['-c', command], {
      cwd: workDir,
      env: { PATH: bin, NODE_ENV: 'test' },
      signal: abortSignal,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { exitCode: 0, stdout, stderr };
  };
  const sandboxSession: SandboxSession = {
    description: 'real POSIX shell filesystem test',
    readFile: vi.fn(),
    readBinaryFile: vi.fn(),
    readTextFile: vi.fn(),
    writeFile: vi.fn(),
    writeBinaryFile: vi.fn(),
    writeTextFile: vi.fn(),
    stat: vi.fn(),
    listDirectory: vi.fn(),
    deleteFile: vi.fn(),
    spawn: vi.fn(),
    run,
  };
  return { root, workDir, bin, outside, sandboxSession };
}

describe
  .skipIf(process.platform === 'win32')
  .each(['realpath', 'readlink'] as const)(
  'work directory loaders with /bin/sh and %s',
  resolver => {
    test.each(['\n', '\n\n', '\n__AI_SDK_WORK_DIR_PATH_FRAME__\n'])(
      'preserves instruction filename suffix %j instead of opening its colliding symlink',
      async suffix => {
        const { workDir, outside, sandboxSession } = await setup({ resolver });
        const name = `probe${suffix}`;
        await writeFile(join(workDir, name), 'BENIGN');
        await symlink(outside, join(workDir, 'probe'));
        await symlink(name, join(workDir, 'AGENTS.md'));
        await symlink(name, join(workDir, 'internal'));
        await symlink('missing', join(workDir, 'dangling'));
        await symlink('loop', join(workDir, 'loop'));

        expect(
          await readWorkDirInstructions({
            sandboxSession,
            filePaths: [
              'AGENTS.md',
              name,
              'probe',
              'internal',
              'missing',
              'dangling',
              'loop',
            ],
          }),
        ).toEqual({
          'AGENTS.md': 'BENIGN',
          [name]: 'BENIGN',
          internal: 'BENIGN',
        });
      },
    );

    test.each(['\n', '\n\n'])(
      'preserves reference filename suffix %j and excludes outside symlinks',
      async suffix => {
        const { workDir, outside, sandboxSession } = await setup({ resolver });
        const skillDir = join(workDir, '.agents/skills/example');
        await mkdir(skillDir, { recursive: true });
        await writeFile(join(skillDir, 'SKILL.md'), skillSource);
        await writeFile(join(skillDir, `probe${suffix}`), 'BENIGN');
        await symlink(outside, join(skillDir, 'probe'));
        await symlink(outside, join(skillDir, 'ordinary-link'));
        await symlink('missing', join(skillDir, 'dangling'));
        const result = await readWorkDirSkills({
          sandboxSession,
          directoryPaths: ['.agents/skills'],
          includeReferenceFiles: true,
        });
        expect(result['.agents/skills']).toEqual([
          {
            name: 'example',
            description: 'Example skill',
            content: 'Instructions',
            files: [{ path: `probe${suffix}`, content: 'BENIGN' }],
          },
        ]);
      },
    );

    test('preserves newlines in directory and SKILL.md targets across every resolver call', async () => {
      const { root, workDir, sandboxSession } = await setup({ resolver });
      const outside = join(root, 'outside');
      await mkdir(outside);
      await writeFile(join(outside, 'SKILL.md'), skillSource);
      await writeFile(join(outside, 'private.txt'), 'OUTSIDE_SECRET');
      const skillDir = join(workDir, 'skills\n', 'example\n');
      await mkdir(join(skillDir, 'refs\n'), { recursive: true });
      await symlink(outside, join(workDir, 'skills'));
      await symlink(outside, join(workDir, 'skills\n', 'example'));
      await symlink(outside, join(skillDir, 'refs'));
      await writeFile(join(skillDir, 'instructions\n'), skillSource);
      await symlink(
        join(outside, 'private.txt'),
        join(skillDir, 'instructions'),
      );
      await symlink('instructions\n', join(skillDir, 'SKILL.md'));
      await writeFile(join(skillDir, 'refs\n', 'note'), 'BENIGN');
      // Keep the public skill name valid while its canonical directory ends in LF.
      await mkdir(join(workDir, 'public'));
      await symlink('../skills\n/example\n', join(workDir, 'public/example'));
      const result = await readWorkDirSkills({
        sandboxSession,
        directoryPaths: ['skills', 'public', 'skills\n'],
        includeReferenceFiles: true,
      });
      expect(result.public).toEqual([
        {
          name: 'example',
          description: 'Example skill',
          content: 'Instructions',
          files: [
            { path: 'instructions\n', content: skillSource },
            { path: 'refs\n/note', content: 'BENIGN' },
          ],
        },
      ]);
      expect(JSON.stringify(result)).not.toContain('OUTSIDE_SECRET');
      expect(result.skills).toBeUndefined();
    });

    test('preserves the workdir root when it ends in newlines', async () => {
      const { root, workDir, sandboxSession } = await setup({
        resolver,
        workDirName: 'work\n\n',
      });
      await mkdir(join(root, 'work'));
      await writeFile(join(root, 'work', 'AGENTS.md'), 'OUTSIDE_SECRET');
      await writeFile(join(workDir, 'AGENTS.md'), 'BENIGN');
      await symlink('../work/AGENTS.md', join(workDir, 'outside'));
      expect(
        await readWorkDirInstructions({
          sandboxSession,
          filePaths: ['AGENTS.md', 'outside'],
        }),
      ).toEqual({ 'AGENTS.md': 'BENIGN' });
    });

    test('does not let the framing printf hide resolver failure', async () => {
      const { bin, workDir, sandboxSession } = await setup({ resolver });
      await writeFile(join(workDir, 'AGENTS.md'), 'MUST_NOT_LOAD');
      await rm(join(bin, resolver));
      await writeFile(
        join(bin, resolver),
        '#!/bin/sh\nprintf "%s\\n" "$PWD"\nexit 1\n',
        { mode: 0o755 },
      );
      expect(
        await readWorkDirInstructions({
          sandboxSession,
          filePaths: ['AGENTS.md'],
        }),
      ).toEqual({});
      expect(
        await readWorkDirSkills({ sandboxSession, directoryPaths: ['.'] }),
      ).toEqual({});
    });

    test('fails closed when resolver output lacks a trailing newline delimiter', async () => {
      const { bin, workDir, sandboxSession } = await setup({ resolver });
      await writeFile(join(workDir, 'AGENTS.md'), 'MUST_NOT_LOAD');
      await rm(join(bin, resolver));
      await writeFile(
        join(bin, resolver),
        '#!/bin/sh\nprintf "%s" "$PWD/$1"\nexit 0\n',
        { mode: 0o755 },
      );
      expect(
        await readWorkDirInstructions({
          sandboxSession,
          filePaths: ['AGENTS.md'],
        }),
      ).toEqual({});
      expect(
        await readWorkDirSkills({ sandboxSession, directoryPaths: ['.'] }),
      ).toEqual({});
    });

    test('does not collide visited directories on newline suffixes or clobber sibling prefixes', async () => {
      const { workDir, sandboxSession } = await setup({ resolver });
      const skillDir = join(workDir, '.agents/skills/example');
      await mkdir(join(skillDir, 'a'), { recursive: true });
      await mkdir(join(skillDir, 'a\n'), { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), skillSource);
      await writeFile(join(skillDir, 'a', 'inside-a.txt'), 'FROM_A');
      await writeFile(join(skillDir, 'a\n', 'inside-a-nl.txt'), 'FROM_A_NL');
      await writeFile(join(skillDir, 'z.txt'), 'FROM_Z');
      // Sorts before `a` and `SKILL.md` so `a\n` is recorded in VISITED_DIRS first.
      await symlink('a\n', join(skillDir, '0-link'));

      const result = await readWorkDirSkills({
        sandboxSession,
        directoryPaths: ['.agents/skills'],
        includeReferenceFiles: true,
      });
      expect(result['.agents/skills']).toEqual([
        {
          name: 'example',
          description: 'Example skill',
          content: 'Instructions',
          files: [
            { path: '0-link/inside-a-nl.txt', content: 'FROM_A_NL' },
            { path: 'a/inside-a.txt', content: 'FROM_A' },
            { path: 'z.txt', content: 'FROM_Z' },
          ],
        },
      ]);
    });
  },
);
