import { describe, expect, test } from 'vitest';
import {
  expandPolicyGlobPattern,
  matchPosixGlob,
  normalizeToolFilePath,
} from './match-file-path-glob';

describe('normalizeToolFilePath', () => {
  test('resolves relative paths and normalizes traversal against workDir', () => {
    expect(
      normalizeToolFilePath({
        filePath: 'src/index.ts',
        workDir: '/workspace/app',
        homeDir: '/home/u',
      }),
    ).toBe('/workspace/app/src/index.ts');

    expect(
      normalizeToolFilePath({
        filePath: '../.env',
        workDir: '/workspace/app',
        homeDir: '/home/u',
      }),
    ).toBe('/workspace/.env');
  });

  test('expands tilde against homeDir and fails closed when homeDir is unknown', () => {
    expect(
      normalizeToolFilePath({
        filePath: '~/.ssh/id_rsa',
        workDir: '/workspace/app',
        homeDir: '/home/u',
      }),
    ).toBe('/home/u/.ssh/id_rsa');

    expect(
      normalizeToolFilePath({
        filePath: '~/file.txt',
        workDir: '/workspace/app',
        homeDir: undefined,
      }),
    ).toBeUndefined();
  });

  test('rejects empty paths, NUL bytes, and backslashes', () => {
    for (const filePath of ['', 'a\0b', 'src\\index.ts']) {
      expect(
        normalizeToolFilePath({
          filePath,
          workDir: '/workspace/app',
          homeDir: '/home/u',
        }),
      ).toBeUndefined();
    }
  });
});

describe('expandPolicyGlobPattern & matchPosixGlob', () => {
  test('matches workDir globs, nested dotfiles, and respects path boundaries', () => {
    const workDirGlob = expandPolicyGlobPattern({
      pattern: '$WORKDIR/**',
      workDir: '/workspace/app',
      homeDir: '/home/u',
    })!;
    expect(
      matchPosixGlob({ path: '/workspace/app/index.ts', pattern: workDirGlob }),
    ).toBe(true);
    expect(
      matchPosixGlob({ path: '/workspace/app/.env', pattern: workDirGlob }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app-other/index.ts',
        pattern: workDirGlob,
      }),
    ).toBe(false);
  });

  test('matches zero-depth and deep segments for /**/ globs including dotfiles', () => {
    const envGlob = expandPolicyGlobPattern({
      pattern: '/**/.env*',
      workDir: '/workspace/app',
      homeDir: '/home/u',
    })!;
    expect(matchPosixGlob({ path: '/.env', pattern: envGlob })).toBe(true);
    expect(
      matchPosixGlob({ path: '/workspace/app/.env', pattern: envGlob }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/packages/a/.env.local',
        pattern: envGlob,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({ path: '/workspace/app/env.ts', pattern: envGlob }),
    ).toBe(false);

    const agentsGlob = expandPolicyGlobPattern({
      pattern: '$WORKDIR/**/AGENTS.md',
      workDir: '/workspace/app',
      homeDir: '/home/u',
    })!;
    expect(
      matchPosixGlob({ path: '/workspace/app/AGENTS.md', pattern: agentsGlob }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/sub/dir/AGENTS.md',
        pattern: agentsGlob,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/MY-AGENTS.md',
        pattern: agentsGlob,
      }),
    ).toBe(false);
  });

  test('expands $HOME patterns and returns undefined when homeDir is unavailable', () => {
    expect(
      expandPolicyGlobPattern({
        pattern: '$HOME/.config/**',
        workDir: '/workspace/app',
        homeDir: '/home/u',
      }),
    ).toBe('/home/u/.config/**');
    expect(
      expandPolicyGlobPattern({
        pattern: '$HOME/.config/**',
        workDir: '/workspace/app',
        homeDir: undefined,
      }),
    ).toBeUndefined();
  });

  test('matches line terminators in file and directory names inside recursive wildcards', () => {
    const workDirGlob = expandPolicyGlobPattern({
      pattern: '$WORKDIR/**',
      workDir: '/workspace/app',
    })!;
    for (const terminator of ['\n', '\r', '\u2028', '\u2029']) {
      expect(
        matchPosixGlob({
          path: `/workspace/app/a${terminator}b`,
          pattern: workDirGlob,
        }),
      ).toBe(true);
      expect(
        matchPosixGlob({
          path: `/workspace/app/a${terminator}b/c.ts`,
          pattern: workDirGlob,
        }),
      ).toBe(true);
    }

    const agentsGlob = expandPolicyGlobPattern({
      pattern: '$WORKDIR/**/AGENTS.md',
      workDir: '/workspace/app',
    })!;
    expect(
      matchPosixGlob({
        path: '/workspace/app/a\nb/AGENTS.md',
        pattern: agentsGlob,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/\r\n/AGENTS.md',
        pattern: agentsGlob,
      }),
    ).toBe(true);

    expect(matchPosixGlob({ path: '/a\nb/c.ts', pattern: '/**/c.ts' })).toBe(
      true,
    );
    expect(matchPosixGlob({ path: 'a\u2028b/c.ts', pattern: '**/c.ts' })).toBe(
      true,
    );
    expect(matchPosixGlob({ path: '/a\nb/c.ts', pattern: '**' })).toBe(true);
  });

  test('keeps * and ? from crossing path separators while matching line terminators', () => {
    expect(matchPosixGlob({ path: '/a/b\nc', pattern: '/a/*' })).toBe(true);
    expect(matchPosixGlob({ path: '/a/b/c', pattern: '/a/*' })).toBe(false);
    expect(matchPosixGlob({ path: '/a/\r', pattern: '/a/*' })).toBe(true);

    expect(matchPosixGlob({ path: '/a/b', pattern: '/a/?' })).toBe(true);
    expect(matchPosixGlob({ path: '/a/\u2028', pattern: '/a/?' })).toBe(true);
    expect(matchPosixGlob({ path: '/a/bc', pattern: '/a/?' })).toBe(false);
    expect(matchPosixGlob({ path: '/a/bc/c', pattern: '/a/?/c' })).toBe(false);
    expect(matchPosixGlob({ path: '/a/b/c', pattern: '/a/?/c' })).toBe(true);
  });

  test('treats backslash-escaped metacharacters as literals', () => {
    expect(
      matchPosixGlob({ path: '/w/[app]/x', pattern: '/w/\\[app\\]/x' }),
    ).toBe(true);
    expect(matchPosixGlob({ path: '/w/a/x', pattern: '/w/\\[app\\]/x' })).toBe(
      false,
    );
    expect(matchPosixGlob({ path: '/w/a*b', pattern: '/w/a\\*b' })).toBe(true);
    expect(matchPosixGlob({ path: '/w/axb', pattern: '/w/a\\*b' })).toBe(false);
    expect(matchPosixGlob({ path: '/w/a?b', pattern: '/w/a\\?b' })).toBe(true);
    expect(matchPosixGlob({ path: '/w/axb', pattern: '/w/a\\?b' })).toBe(false);
  });

  test('keeps workDir and homeDir roots literal when they contain glob syntax', () => {
    const workDirGlob = expandPolicyGlobPattern({
      pattern: '$WORKDIR/protected/**',
      workDir: '/workspace/[app]',
    })!;
    expect(workDirGlob).toBe('/workspace/\\[app\\]/protected/**');
    expect(
      matchPosixGlob({
        path: '/workspace/[app]/protected/x.ts',
        pattern: workDirGlob,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/a/protected/x.ts',
        pattern: workDirGlob,
      }),
    ).toBe(false);

    for (const root of ['*', '?']) {
      const glob = expandPolicyGlobPattern({
        pattern: '$WORKDIR/protected/**',
        workDir: `/workspace/${root}`,
      })!;
      expect(
        matchPosixGlob({
          path: `/workspace/${root}/protected/x.ts`,
          pattern: glob,
        }),
      ).toBe(true);
      expect(
        matchPosixGlob({
          path: '/workspace/other/protected/x.ts',
          pattern: glob,
        }),
      ).toBe(false);
    }

    const homeDirGlob = expandPolicyGlobPattern({
      pattern: '$HOME/.ssh/**',
      workDir: '/workspace/app',
      homeDir: '/home/[app]',
    })!;
    expect(homeDirGlob).toBe('/home/\\[app\\]/.ssh/**');
    expect(
      matchPosixGlob({ path: '/home/[app]/.ssh/id_rsa', pattern: homeDirGlob }),
    ).toBe(true);
    expect(
      matchPosixGlob({ path: '/home/a/.ssh/id_rsa', pattern: homeDirGlob }),
    ).toBe(false);
  });
});
