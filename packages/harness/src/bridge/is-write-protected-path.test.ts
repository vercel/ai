import * as fsPromises from 'node:fs/promises';
import {
  link,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isWriteProtectedPath } from './is-write-protected-path';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof fsPromises>();
  return { ...actual, stat: vi.fn(actual.stat) };
});

const WRITE_PROTECTION_TEST_ENTRIES = [
  '.agents/skills',
  '.claude',
  'config.json',
];

/*
 * Each case prepares a fresh working directory and names the workdir-relative
 * paths that a write tool call would touch. The tests for
 * `isSandboxWriteProtectedPath` in `@ai-sdk/harness/utils` run the same cases,
 * since both helpers must agree.
 */
const WRITE_PROTECTION_TEST_CASES: ReadonlyArray<{
  name: string;
  setup?: (workDir: string) => Promise<void>;
  paths: string[];
  protected: boolean;
}> = [
  {
    name: 'an unprotected file',
    setup: withSkill,
    paths: ['TEST.md'],
    protected: false,
  },
  {
    name: 'a file inside a protected directory',
    setup: withSkill,
    paths: ['.agents/skills/test/SKILL.md'],
    protected: true,
  },
  {
    name: 'a new file inside a missing protected directory',
    paths: ['.claude/settings.json'],
    protected: true,
  },
  {
    name: 'a protected file',
    paths: ['config.json'],
    protected: true,
  },
  {
    name: 'a case variant of a missing protected file',
    paths: ['CONFIG.JSON'],
    protected: true,
  },
  {
    name: 'a child of a case-variant missing protected directory',
    paths: ['.CLAUDE/settings.json'],
    protected: true,
  },
  {
    name: 'a case-variant parent of a missing protected directory',
    paths: ['.AGENTS'],
    protected: true,
  },
  {
    name: 'a distinct ASCII sibling of a missing protected directory',
    paths: ['.CLAUDE-OTHER/settings.json'],
    protected: false,
  },
  {
    name: 'a Unicode case variant of a missing protected directory',
    paths: ['.agents/s\u212aills/new/SKILL.md'],
    protected: true,
  },
  {
    name: 'a new file with a non-ASCII name',
    paths: ['r\u00e9sum\u00e9.md'],
    protected: false,
  },
  {
    name: 'a new file with a non-Latin name',
    paths: ['新文件.txt'],
    protected: false,
  },
  {
    name: 'a new file in a new non-ASCII directory',
    paths: ['caf\u00e9/notes.md'],
    protected: false,
  },
  {
    name: 'an existing file with a non-ASCII name',
    setup: async workDir => {
      await writeFile(path.join(workDir, 'na\u00efve.md'), 'notes\n');
    },
    paths: ['na\u00efve.md'],
    protected: false,
  },
  {
    name: 'a parent of a protected directory',
    setup: withSkill,
    paths: ['.agents'],
    protected: true,
  },
  {
    name: 'a sibling sharing a protected name prefix',
    setup: withSkill,
    paths: ['.agents/skills-other/file.md'],
    protected: false,
  },
  {
    name: 'any of several paths',
    setup: withSkill,
    paths: ['TEST.md', '.agents/skills/test/SKILL.md'],
    protected: true,
  },
  {
    name: 'an alias that points into a protected directory',
    setup: async workDir => {
      await withSkill(workDir);
      await symlink('.agents/skills', path.join(workDir, 'skills'));
    },
    paths: ['skills/test/SKILL.md'],
    protected: true,
  },
  {
    name: 'the target of a symlink inside a protected directory',
    setup: async workDir => {
      await withSkill(workDir);
      await mkdir(path.join(workDir, 'shared'));
      await symlink(
        '../../shared',
        path.join(workDir, '.agents/skills/shared'),
      );
    },
    paths: ['shared/new.md'],
    protected: true,
  },
  {
    name: 'a target reached through nested symlinks',
    setup: async workDir => {
      await withSkill(workDir);
      await mkdir(path.join(workDir, 'first'));
      await mkdir(path.join(workDir, 'second'));
      await symlink('../../first', path.join(workDir, '.agents/skills/first'));
      await symlink('../second', path.join(workDir, 'first/second'));
    },
    paths: ['second/new.md'],
    protected: true,
  },
  {
    name: 'a file targeted by a symlink inside a protected directory',
    setup: async workDir => {
      await withSkill(workDir);
      await writeFile(path.join(workDir, 'notes.md'), 'notes\n');
      await symlink(
        '../../notes.md',
        path.join(workDir, '.agents/skills/notes.md'),
      );
    },
    paths: ['notes.md'],
    protected: true,
  },
  {
    name: 'a hard-linked file while a protected path exists',
    setup: async workDir => {
      await withSkill(workDir);
      await link(
        path.join(workDir, '.agents/skills/test/SKILL.md'),
        path.join(workDir, 'hard.md'),
      );
    },
    paths: ['hard.md'],
    protected: true,
  },
  {
    name: 'a hard-linked file while no protected path exists',
    setup: async workDir => {
      await writeFile(path.join(workDir, 'one.md'), 'one\n');
      await link(path.join(workDir, 'one.md'), path.join(workDir, 'two.md'));
    },
    paths: ['two.md'],
    protected: false,
  },
  {
    name: 'any write while a protected directory holds a dangling symlink',
    setup: async workDir => {
      await withSkill(workDir);
      await symlink('missing', path.join(workDir, '.agents/skills/dangling'));
    },
    paths: ['TEST.md'],
    protected: true,
  },
  {
    name: 'a looping symlink',
    setup: async workDir => {
      await symlink('loop-b', path.join(workDir, 'loop-a'));
      await symlink('loop-a', path.join(workDir, 'loop-b'));
    },
    paths: ['loop-a'],
    protected: true,
  },
  {
    name: 'a normalized parent component after a symlink',
    setup: async workDir => {
      await withSkill(workDir);
      await mkdir(path.join(workDir, 'deep/nested'), { recursive: true });
      await symlink('deep/nested', path.join(workDir, 'link'));
    },
    paths: ['link/../.agents/skills/new.md'],
    protected: true,
  },
  {
    name: 'any write when protected directories exceed the scan limit',
    setup: async workDir => {
      await mkdir(path.join(workDir, '.agents/skills/many'), {
        recursive: true,
      });
      await Promise.all(
        Array.from({ length: 2001 }, (_, index) =>
          writeFile(path.join(workDir, `.agents/skills/many/${index}.md`), ''),
        ),
      );
    },
    paths: ['TEST.md'],
    protected: true,
  },
];

async function withSkill(workDir: string): Promise<void> {
  await mkdir(path.join(workDir, '.agents/skills/test'), { recursive: true });
  await writeFile(
    path.join(workDir, '.agents/skills/test/SKILL.md'),
    '---\nname: test\ndescription: Test skill.\n---\n',
  );
}

describe('isWriteProtectedPath', () => {
  const directories: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(
      directories
        .splice(0)
        .map(directory => rm(directory, { recursive: true, force: true })),
    );
  });

  async function createWorkDir(): Promise<string> {
    const directory = await mkdtemp(
      path.join(
        process.env.AI_SDK_WRITE_PROTECTION_TEST_DIR ?? tmpdir(),
        'write-protection-',
      ),
    );
    directories.push(directory);
    return directory;
  }

  it.each(WRITE_PROTECTION_TEST_CASES)(
    'reports $name as protected: $protected',
    async testCase => {
      const workDir = await createWorkDir();
      await testCase.setup?.(workDir);
      await expect(
        isWriteProtectedPath({
          workDir,
          paths: testCase.paths,
          writeProtectedPaths: WRITE_PROTECTION_TEST_ENTRIES,
        }),
      ).resolves.toBe(testCase.protected);
    },
  );

  it('resolves relative paths against cwd', async () => {
    const workDir = await createWorkDir();
    await mkdir(path.join(workDir, '.claude'));
    await expect(
      isWriteProtectedPath({
        workDir,
        cwd: path.join(workDir, '.claude'),
        paths: ['settings.json'],
        writeProtectedPaths: WRITE_PROTECTION_TEST_ENTRIES,
      }),
    ).resolves.toBe(true);
  });

  it('accepts absolute paths', async () => {
    const workDir = await realpath(await createWorkDir());
    await expect(
      isWriteProtectedPath({
        workDir,
        paths: [path.join(workDir, '.claude/settings.json')],
        writeProtectedPaths: WRITE_PROTECTION_TEST_ENTRIES,
      }),
    ).resolves.toBe(true);
  });

  it.each([
    { name: 'no paths', paths: [] },
    { name: 'an empty path', paths: [''] },
    {
      name: 'a relative path without an absolute cwd',
      paths: ['TEST.md'],
      cwd: 'relative',
    },
  ])('reports $name as protected', async ({ paths, cwd }) => {
    const workDir = await createWorkDir();
    await expect(
      isWriteProtectedPath({
        workDir,
        cwd,
        paths,
        writeProtectedPaths: WRITE_PROTECTION_TEST_ENTRIES,
      }),
    ).resolves.toBe(true);
  });

  it('compares existing case variants using filesystem identity', async ({
    skip,
  }) => {
    const workDir = await createWorkDir();
    await mkdir(path.join(workDir, '.github'));
    await writeFile(path.join(workDir, '.github/mcp.json'), '{}');
    const exact = await stat(path.join(workDir, '.github/mcp.json'));
    const variant = await stat(path.join(workDir, '.GITHUB/MCP.JSON')).catch(
      () => undefined,
    );
    if (
      variant == null ||
      exact.dev !== variant.dev ||
      exact.ino !== variant.ino
    ) {
      // Run this suite with AI_SDK_WRITE_PROTECTION_TEST_DIR on a case-insensitive
      // filesystem to exercise actual name equivalence, not a mock of fs APIs.
      skip();
      return;
    }
    for (const [paths, writeProtectedPaths] of [
      [['.GITHUB/MCP.JSON'], ['.github/mcp.json']],
      [['.GITHUB'], ['.github/mcp.json']],
      [['.GITHUB/new.json'], ['.github']],
      [['.GITHUB/NEW.JSON'], ['.github/new.json']],
      [['ordinary.txt', '.GITHUB/MCP.JSON'], ['.github/mcp.json']],
    ] as Array<[string[], string[]]>) {
      await expect(
        isWriteProtectedPath({ workDir, paths, writeProtectedPaths }),
      ).resolves.toBe(true);
    }
    // A symlink out of a protected tree must still be collected when its
    // canonical spelling uses a differently cased workspace name.
    await mkdir(path.join(workDir, 'shared'));
    await symlink('../shared', path.join(workDir, '.github/link'));
    const paths = ['shared/new.json'];
    const writeProtectedPaths = ['.GITHUB'];
    await expect(
      isWriteProtectedPath({ workDir, paths, writeProtectedPaths }),
    ).resolves.toBe(true);
  });

  it('distinguishes existing case variants on a case-sensitive filesystem', async ({
    skip,
  }) => {
    const workDir = await createWorkDir();
    await mkdir(path.join(workDir, '.github'));
    if (await stat(path.join(workDir, '.GITHUB')).catch(() => undefined)) {
      skip();
      return;
    }
    await mkdir(path.join(workDir, '.GITHUB'));
    await writeFile(path.join(workDir, '.github/mcp.json'), '{}');
    await writeFile(path.join(workDir, '.GITHUB/MCP.JSON'), '{}');
    const paths = ['.GITHUB/MCP.JSON'];
    const writeProtectedPaths = ['.github/mcp.json'];
    await expect(
      isWriteProtectedPath({ workDir, paths, writeProtectedPaths }),
    ).resolves.toBe(false);
  });

  it('fails closed for ambiguous missing Unicode names', async () => {
    const workDir = await createWorkDir();
    const paths = ['cafe\u0301/settings.json'];
    const writeProtectedPaths = ['caf\u00e9'];
    await expect(
      isWriteProtectedPath({ workDir, paths, writeProtectedPaths }),
    ).resolves.toBe(true);
  });

  it('requires approval when filesystem identity inspection fails', async () => {
    const workDir = await createWorkDir();
    vi.mocked(fsPromises.stat).mockRejectedValueOnce(
      Object.assign(new Error('Unable to inspect identity'), { code: 'EIO' }),
    );
    await expect(
      isWriteProtectedPath({
        workDir,
        paths: ['ordinary.txt'],
        writeProtectedPaths: ['config.json'],
      }),
    ).resolves.toBe(true);
  });

  it('rejects invalid protected path entries', async () => {
    const workDir = await createWorkDir();
    for (const entry of ['', '/etc', '../outside', 'a/./b', 'a//b']) {
      await expect(
        isWriteProtectedPath({
          workDir,
          paths: ['TEST.md'],
          writeProtectedPaths: [entry],
        }),
      ).rejects.toThrow(TypeError);
    }
  });
});
