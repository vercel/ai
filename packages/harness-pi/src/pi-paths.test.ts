import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createDeniedPathLineMatcher,
  createPiPathMapper,
  isDeniedMissingPath,
  isInsidePosixPathFolded,
  type PiFileToolPathPolicy,
} from './pi-paths';

const sandboxWorkDir = '/sandbox/work/session';

function createPolicyMapper(policy: PiFileToolPathPolicy) {
  return createPiPathMapper({
    sandboxWorkDir,
    readableRoots: policy.readableRoots?.map(sandboxDir => ({ sandboxDir })),
    writableRoots: policy.writableRoots,
    deniedRoots: policy.deniedRoots,
  });
}

describe('createPiPathMapper', () => {
  it('translates relative paths to sandbox POSIX paths', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toSandboxPath('src/foo.ts')).toBe(
      `${sandboxWorkDir}/src/foo.ts`,
    );
  });

  it('handles the workspace root itself', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toSandboxPath('.')).toBe(sandboxWorkDir);
  });

  it('returns already-sandbox absolute paths inside the sandbox root unchanged', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toSandboxPath(`${sandboxWorkDir}/already/here.ts`)).toBe(
      `${sandboxWorkDir}/already/here.ts`,
    );
  });

  it('throws when a path escapes the workspace', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(() => mapper.toSandboxPath('../escape.ts')).toThrow(
      /escapes the workspace/,
    );
  });

  it('accepts two-dot-prefixed names inside the workspace', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toSandboxPath('..notes/file.txt')).toBe(
      `${sandboxWorkDir}/..notes/file.txt`,
    );
    expect(mapper.assertSandboxPath(`${sandboxWorkDir}/..notes/file.txt`)).toBe(
      `${sandboxWorkDir}/..notes/file.txt`,
    );
    expect(() => mapper.assertSandboxPath('/sandbox/work/escape.txt')).toThrow(
      /escapes the workspace/,
    );
  });

  it('allows configured read-only sandbox roots for readable paths', () => {
    const mapper = createPiPathMapper({
      sandboxWorkDir,
      readableRoots: [{ sandboxDir: '/home/vercel-sandbox/.agents/skills' }],
    });
    expect(
      mapper.toReadableSandboxPath(
        '/home/vercel-sandbox/.agents/skills/weather-codes/SKILL.md',
      ),
    ).toBe('/home/vercel-sandbox/.agents/skills/weather-codes/SKILL.md');
    expect(() =>
      mapper.toSandboxPath(
        '/home/vercel-sandbox/.agents/skills/weather-codes/SKILL.md',
      ),
    ).toThrow(/escapes the workspace/);
  });

  it('refuses readable paths inside a denied root', () => {
    const mapper = createPiPathMapper({
      sandboxWorkDir,
      readableRoots: [{ sandboxDir: '/home/vercel-sandbox' }],
      deniedRoots: ['/home/vercel-sandbox/.credentials'],
    });

    expect(() =>
      mapper.toReadableSandboxPath('/home/vercel-sandbox/.credentials/token'),
    ).toThrow(/inside a denied root/);
    expect(() =>
      mapper.assertReadableSandboxPath('/home/vercel-sandbox/.credentials'),
    ).toThrow(/inside a denied root/);
    expect(
      mapper.toReadableSandboxPath('/home/vercel-sandbox/.credentials-old/a'),
    ).toBe('/home/vercel-sandbox/.credentials-old/a');
  });

  it('refuses workspace paths inside a denied root', () => {
    const mapper = createPiPathMapper({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/.private`],
    });

    expect(() => mapper.toReadableSandboxPath('.private/journal')).toThrow(
      /inside a denied root/,
    );
    expect(() => mapper.toSandboxPath('.private/journal')).toThrow(
      /inside a denied root/,
    );
    expect(() =>
      mapper.assertSandboxPath(`${sandboxWorkDir}/.private/journal`),
    ).toThrow(/inside a denied root/);
    expect(mapper.toSandboxPath('src/foo.ts')).toBe(
      `${sandboxWorkDir}/src/foo.ts`,
    );
  });

  it('denies two-dot-prefixed descendants and includes two-dot-prefixed denied roots in recursive exclusions', () => {
    const mapper = createPiPathMapper({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/private`, `${sandboxWorkDir}/..private`],
    });

    expect(() =>
      mapper.toReadableSandboxPath('private/..backup/token.txt'),
    ).toThrow(/inside a denied root/);
    expect(() =>
      mapper.toReadableSandboxPath(`${sandboxWorkDir}/..private/token.txt`),
    ).toThrow(/inside a denied root/);
    expect(mapper.relativeDeniedRootsUnder(sandboxWorkDir)).toEqual([
      'private',
      '..private',
    ]);
    expect(
      mapper.toReadableSandboxPath('private-copy/..backup/token.txt'),
    ).toBe(`${sandboxWorkDir}/private-copy/..backup/token.txt`);
  });

  it('expands ~ against the configured home directory', () => {
    const mapper = createPiPathMapper({
      sandboxWorkDir,
      homeDir: '/home/vercel-sandbox',
      readableRoots: [{ sandboxDir: '/home/vercel-sandbox' }],
    });

    expect(mapper.toReadableSandboxPath('~/notes.txt')).toBe(
      '/home/vercel-sandbox/notes.txt',
    );
    expect(mapper.toReadableSandboxPath('~')).toBe('/home/vercel-sandbox');
    expect(() => mapper.toSandboxPath('~/notes.txt')).toThrow(
      /escapes the workspace/,
    );
  });

  it('treats ~ as a workspace-relative name without a home directory', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toReadableSandboxPath('~/notes.txt')).toBe(
      `${sandboxWorkDir}/~/notes.txt`,
    );
  });

  it('allows additional read-only roots without making them writable', () => {
    const mapper = createPolicyMapper({
      readableRoots: ['/mnt/reference/../reference'],
    });
    const referencePath = '/mnt/reference/catalog.json';

    expect(mapper.toReadableSandboxPath(referencePath)).toBe(referencePath);
    expect(mapper.assertReadableSandboxPath(referencePath)).toBe(referencePath);
    expect(() => mapper.toSandboxPath(referencePath)).toThrow(
      /escapes the workspace/,
    );
    expect(() => mapper.assertSandboxPath(referencePath)).toThrow(
      /escapes the workspace/,
    );
  });

  it('makes writable roots readable and keeps path-prefix boundaries', () => {
    const mapper = createPolicyMapper({ writableRoots: ['/tmp/'] });

    expect(mapper.toSandboxPath('/tmp/output.json')).toBe('/tmp/output.json');
    expect(mapper.toReadableSandboxPath('/tmp/output.json')).toBe(
      '/tmp/output.json',
    );
    expect(mapper.assertSandboxPath('/tmp/output.json')).toBe(
      '/tmp/output.json',
    );
    expect(() => mapper.toSandboxPath('/tmp-evil/output.json')).toThrow(
      /escapes the workspace/,
    );
    expect(() => mapper.toReadableSandboxPath('/tmp-evil/output.json')).toThrow(
      /escapes the workspace/,
    );
  });

  it('requires every public policy root to be an absolute sandbox path', () => {
    expect(() => createPolicyMapper({ readableRoots: ['reference'] })).toThrow(
      'Pi readable root must be an absolute sandbox path: reference',
    );
    expect(() => createPolicyMapper({ writableRoots: ['scratch'] })).toThrow(
      'Pi writable root must be an absolute sandbox path: scratch',
    );
    expect(() => createPolicyMapper({ deniedRoots: ['private'] })).toThrow(
      'Pi denied root must be an absolute sandbox path: private',
    );
  });

  it('gives denied roots precedence over every readable and writable root', () => {
    const skillRoot = '/home/vercel-sandbox/.agents/skills';
    const mapper = createPiPathMapper({
      sandboxWorkDir,
      readableRoots: [
        { sandboxDir: skillRoot },
        { sandboxDir: '/mnt/reference' },
      ],
      writableRoots: ['/tmp'],
      deniedRoots: [
        `${sandboxWorkDir}/private`,
        `${skillRoot}/private`,
        '/mnt/reference/private',
        '/tmp/private',
      ],
    });

    expect(() => mapper.toSandboxPath('private/token')).toThrow(
      /inside a denied root/,
    );
    expect(() =>
      mapper.toReadableSandboxPath(`${skillRoot}/private/SKILL.md`),
    ).toThrow(/inside a denied root/);
    expect(() =>
      mapper.toReadableSandboxPath('/mnt/reference/private/data.json'),
    ).toThrow(/inside a denied root/);
    expect(() => mapper.toSandboxPath('/tmp/private/result.json')).toThrow(
      /inside a denied root/,
    );

    expect(mapper.toSandboxPath(`${sandboxWorkDir}/public.txt`)).toBe(
      `${sandboxWorkDir}/public.txt`,
    );
    expect(mapper.toReadableSandboxPath(`${skillRoot}/public/SKILL.md`)).toBe(
      `${skillRoot}/public/SKILL.md`,
    );
    expect(mapper.toReadableSandboxPath('/mnt/reference/public.json')).toBe(
      '/mnt/reference/public.json',
    );
    expect(mapper.toSandboxPath('/tmp/public.json')).toBe('/tmp/public.json');
  });

  it('reports workspace membership with normalized boundary-safe checks', () => {
    const mapper = createPolicyMapper({ writableRoots: ['/tmp'] });

    expect(mapper.isWorkspacePath(sandboxWorkDir)).toBe(true);
    expect(
      mapper.isWorkspacePath(`${sandboxWorkDir}/src/../package.json`),
    ).toBe(true);
    expect(mapper.isWorkspacePath(`${sandboxWorkDir}-other/file.txt`)).toBe(
      false,
    );
    expect(mapper.isWorkspacePath('/tmp/output.json')).toBe(false);
  });

  it('returns normalized denied descendants within a recursive root', () => {
    const mapper = createPolicyMapper({
      deniedRoots: [
        `${sandboxWorkDir}/private`,
        `${sandboxWorkDir}/nested/../credentials`,
        '/tmp/private',
        '/tmp-other/not-a-descendant',
      ],
    });

    expect(mapper.relativeDeniedRootsUnder(sandboxWorkDir)).toEqual([
      'private',
      'credentials',
    ]);
    expect(mapper.relativeDeniedRootsUnder('/tmp')).toEqual(['private']);
    expect(mapper.relativeDeniedRootsUnder('/tmp/private')).toEqual(['']);
  });

  it('toRelativePath returns "." for the sandbox root', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toRelativePath(sandboxWorkDir)).toBe('.');
  });

  it('toRelativePath returns POSIX-relative form for nested paths', () => {
    const mapper = createPiPathMapper({ sandboxWorkDir });
    expect(mapper.toRelativePath(`${sandboxWorkDir}/a/b/c.ts`)).toBe(
      'a/b/c.ts',
    );
  });

  describe('folded missing-path denied root matching', () => {
    it.each([
      [
        `${sandboxWorkDir}/private`,
        `${sandboxWorkDir}/PRIVATE/secret.txt`,
        true,
      ],
      [
        `${sandboxWorkDir}/docs/book.pdf`,
        `${sandboxWorkDir}/docs/Book.pdf`,
        true,
      ],
      [
        `${sandboxWorkDir}/caf\u00e9`,
        `${sandboxWorkDir}/cafe\u0301/a.txt`,
        true,
      ],
      [
        `${sandboxWorkDir}/Stra\u00dfe`,
        `${sandboxWorkDir}/STRASSE/a.txt`,
        true,
      ],
      [
        `${sandboxWorkDir}/ma\u00dfe/new`,
        `${sandboxWorkDir}/MA\u1e9eE/new/x`,
        true,
      ],
      [
        `${sandboxWorkDir}/.env`,
        `${sandboxWorkDir}/r\u00e9sum\u00e9.txt`,
        false,
      ],
      [`${sandboxWorkDir}/.env`, `${sandboxWorkDir}/\u6587\u6863/a.txt`, false],
      [`${sandboxWorkDir}/\u79d8\u5bc6`, `${sandboxWorkDir}/public.txt`, false],
      [
        `${sandboxWorkDir}/private`,
        `${sandboxWorkDir}/PRIVATE-OTHER/public.txt`,
        false,
      ],
    ])(
      'isInsidePosixPathFolded(%s, %s) => %s',
      (parent, candidate, expected) => {
        expect(isInsidePosixPathFolded(parent, candidate)).toBe(expected);
      },
    );

    it('strips trailing slashes from configured denied roots', () => {
      const mapper = createPolicyMapper({
        deniedRoots: [`${sandboxWorkDir}/.env/`],
      });
      expect(mapper.deniedSandboxRoots).toEqual([`${sandboxWorkDir}/.env`]);
      expect(() => mapper.toReadableSandboxPath('.env')).toThrow(
        /inside a denied root/,
      );
    });

    it('denies missing prefixes under a folded denied root while deferring existing prefixes to kernel identity checks', () => {
      const deniedRoots = [`${sandboxWorkDir}/private`];
      expect(
        isDeniedMissingPath({
          deniedRoots,
          candidate: `${sandboxWorkDir}/PRIVATE/secret.txt`,
          existingDepth: 3, // /sandbox/work/session exists; PRIVATE does not
        }),
      ).toBe(true);
      expect(
        isDeniedMissingPath({
          deniedRoots,
          candidate: `${sandboxWorkDir}/PRIVATE/ok.txt`,
          existingDepth: 4, // /sandbox/work/session/PRIVATE exists (checked via -ef)
        }),
      ).toBe(false);
    });
  });
});

describe('createDeniedPathLineMatcher', () => {
  const deniedRoots = [`${sandboxWorkDir}/private`, `${sandboxWorkDir}/.env`];

  // The per-prefix comparison the matcher replaces: normalize every prefix that
  // ends in front of a grep separator and compare it to each denied root.
  const referenceDeniedLine = (
    line: string,
    roots: ReadonlyArray<string>,
  ): boolean => {
    for (const match of line.matchAll(/(?::\d+:|-\d+-)/g)) {
      const displayPath = line.slice(0, match.index);
      if (!displayPath) continue;
      const absolutePath = path.posix.isAbsolute(displayPath)
        ? displayPath
        : path.posix.join(sandboxWorkDir, displayPath);
      if (roots.some(root => isInsidePosixPathFolded(root, absolutePath))) {
        return true;
      }
    }
    return false;
  };

  it('matches the per-prefix folded comparison for representative lines', () => {
    const prefixes = [
      '',
      'a',
      'a/b',
      '.',
      './a',
      'a/./b',
      'a//b',
      'a/',
      'a/..',
      '..',
      '../private',
      '../a',
      'a/../private',
      'private/..',
      'private/x/..',
      'a/b/../../../private',
      'x/../private/token.txt',
      '..//private',
      'private/./token.txt',
      '../..',
      '/..',
      'private',
      'PRIVATE',
      'private/',
      'private/token.txt',
      'private/token.txt/',
      '.env',
      '.ENV',
      '.env/',
      'stra\u00dfe/a',
      'STRASSE/a',
      'cafe\u0301/a',
      'caf\u00e9/a',
      '..notes/a',
      '../other/x',
      '../../other/x',
      'x:12:y',
      'private:12:notes.txt',
      `${sandboxWorkDir}/private/token.txt`,
      `${sandboxWorkDir}/public.txt`,
      '/etc/passwd',
      '/',
    ];
    const bodies = ['', 'text', ':1:match', '-2-context', ':12:a:12:b'];
    // Denied roots inside the sandbox, next to it, equal to it, and at the
    // filesystem root.
    const rootSets = [
      deniedRoots,
      [`${sandboxWorkDir}/private`, '/sandbox/work/other'],
      [sandboxWorkDir],
      ['/'],
    ];

    for (const roots of rootSets) {
      const matcher = createDeniedPathLineMatcher({
        sandboxWorkDir,
        deniedRoots: roots,
      });
      for (const prefix of prefixes) {
        for (const body of bodies) {
          const line = `${prefix}${body}`;
          expect(
            {
              line,
              denied: matcher(line),
            },
            `line: ${JSON.stringify(line)} roots: ${JSON.stringify(roots)}`,
          ).toEqual({
            line,
            denied: referenceDeniedLine(line, roots),
          });
        }
      }
    }
  });

  it('keeps separator lines and candidates without a real file name', () => {
    const matcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots,
    });
    expect(matcher('--')).toBe(false);
    expect(matcher(':12:only content')).toBe(false);
    expect(matcher('public.txt:1:needle public')).toBe(false);
    expect(matcher('public.txt-1-needle public')).toBe(false);
  });

  it('hides a file name that itself contains a grep separator inside a denied root', () => {
    const matcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/private:12:notes.txt`],
    });
    expect(matcher('private:12:notes.txt:3:needle secret')).toBe(true);
    expect(matcher('private:12:notes.txt-3-needle secret')).toBe(true);
    expect(matcher('public:12:notes.txt:3:needle public')).toBe(false);
  });

  it('hides a long matching line whose real path is inside a denied root', () => {
    const matcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/private`],
    });
    const separators = 350_000; // roughly 1 MiB of separator-filled content
    expect(
      matcher(`private/token.txt:1:needle${':1:'.repeat(separators)}`),
    ).toBe(true);
    expect(
      matcher(`private/token.txt-1-needle${'-1-'.repeat(separators)}`),
    ).toBe(true);
  });

  it('hides denied file names longer than NAME_MAX and names that fold to a shorter root segment', () => {
    // just-bash and some host filesystems do not enforce NAME_MAX, so the
    // comparison bound follows the configured roots instead of a fixed length.
    const longName = 'a'.repeat(300);
    const longMatcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/${longName}`],
    });
    expect(longMatcher(`${longName}:1:needle secret`)).toBe(true);
    expect(longMatcher(`${longName}-1-needle secret`)).toBe(true);
    expect(longMatcher(`${longName}:1:needle public`)).toBe(true);

    // A decomposed name folds to the composed denied segment.
    const foldedMatcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/caf\u00e9`],
    });
    expect(foldedMatcher('cafe\u0301:1:needle secret')).toBe(true);
    expect(foldedMatcher('cafe\u0301-1-needle secret')).toBe(true);
  });

  it('filters large separator-filled lines without folding growing prefixes', () => {
    const matcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/private`],
    });
    const separators = 350_000; // roughly 1 MiB per line
    const lines = [
      `x${':1:'.repeat(separators)}`,
      `x${'-1-'.repeat(separators)}`,
    ];

    for (const line of lines) {
      const normalizeSpy = vi.spyOn(String.prototype, 'normalize');
      let normalizedLengths: number[];
      try {
        expect(matcher(line)).toBe(false);
        normalizedLengths = normalizeSpy.mock.calls.map(
          (_call, index) => String(normalizeSpy.mock.contexts[index]).length,
        );
      } finally {
        normalizeSpy.mockRestore();
      }
      const normalizedCharacters = normalizedLengths.reduce(
        (total, length) => total + length,
        0,
      );

      // Folding only ever sees a single path segment, never a growing prefix.
      expect(normalizedLengths.length).toBeLessThan(200);
      expect(Math.max(0, ...normalizedLengths)).toBeLessThanOrEqual(56);
      expect(normalizedCharacters).toBeLessThan(100_000);
    }
  });

  it('bounds folding for separator chunks that pop back up with ..', () => {
    const matcher = createDeniedPathLineMatcher({
      sandboxWorkDir,
      deniedRoots: [`${sandboxWorkDir}/private`],
    });
    // Each chunk pushes a segment that cannot match and pops it again with
    // `..`, which restores the denied root, so the separators inside the next
    // chunk are candidates again.
    const chunk = (name: string) => `${name}${':1:'.repeat(20)}/../`;
    const lines = [
      `public.txt:1:${chunk('p'.repeat(40)).repeat(400)}`,
      `public.txt:1:${chunk('\u00e9'.repeat(20)).repeat(400)}`,
    ];

    for (const line of lines) {
      const normalizeSpy = vi.spyOn(String.prototype, 'normalize');
      let normalizedLengths: number[];
      try {
        expect(matcher(line)).toBe(false);
        normalizedLengths = normalizeSpy.mock.calls.map(
          (_call, index) => String(normalizeSpy.mock.contexts[index]).length,
        );
      } finally {
        normalizeSpy.mockRestore();
      }
      const normalizedCharacters = normalizedLengths.reduce(
        (total, length) => total + length,
        0,
      );

      // ASCII candidates that cannot match the denied segment length are never
      // folded, and folded candidates stay within the denied segment bound. The
      // longest fold is the completed segment itself, folded once per segment.
      expect(normalizedLengths.length).toBeLessThan(20_000);
      expect(Math.max(0, ...normalizedLengths)).toBeLessThanOrEqual(120);
      expect(normalizedCharacters).toBeLessThan(1_000_000);
    }
  });
});
