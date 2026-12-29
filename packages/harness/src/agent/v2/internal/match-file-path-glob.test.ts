import { describe, expect, test } from 'vitest';
import {
  MAX_TOOL_FILE_PATH_LENGTH,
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

  test('rejects empty paths, NUL bytes, backslashes, and oversized paths', () => {
    for (const filePath of [
      '',
      'a\0b',
      'src\\index.ts',
      `/${'a'.repeat(MAX_TOOL_FILE_PATH_LENGTH)}`,
    ]) {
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

  test('supports conservative case-insensitive and Unicode-folded matching', () => {
    const agentsGlob = expandPolicyGlobPattern({
      pattern: '/**/AGENTS.md',
      workDir: '/workspace/app',
      homeDir: '/home/u',
    })!;
    expect(
      matchPosixGlob({ path: '/workspace/app/agents.md', pattern: agentsGlob }),
    ).toBe(false);
    expect(
      matchPosixGlob({
        path: '/workspace/app/agents.md',
        pattern: agentsGlob,
        caseInsensitive: true,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/AGENT\u017f.md',
        pattern: agentsGlob,
        caseInsensitive: true,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/\u65e5\u672c\u8a9e.md',
        pattern: agentsGlob,
        caseInsensitive: true,
      }),
    ).toBe(false);

    const nfcPattern = '/workspace/caf\u00e9/**';
    expect(
      matchPosixGlob({
        path: '/workspace/cafe\u0301/secret.txt',
        pattern: nfcPattern,
        caseInsensitive: true,
      }),
    ).toBe(true);

    const kelvinPattern = '/workspace/key.env';
    expect(
      matchPosixGlob({
        path: '/workspace/\u212aey.ENV',
        pattern: kelvinPattern,
        caseInsensitive: true,
      }),
    ).toBe(true);

    expect(
      matchPosixGlob({
        path: '/workspace/app/AGE\u200cNTS.md',
        pattern: agentsGlob,
        caseInsensitive: true,
      }),
    ).toBe(true);

    expect(
      matchPosixGlob({
        path: '/workspace/app/.ag\u200cents/skills/x/SKILL.md',
        pattern: '/**/.agents/**',
        caseInsensitive: true,
      }),
    ).toBe(true);

    expect(
      matchPosixGlob({
        path: '/workspace/cafe\u0301/file.txt',
        pattern: '/workspace/caf\u00e9/**',
      }),
    ).toBe(false);
    expect(
      matchPosixGlob({
        path: '/workspace/CAFE\u0301/file.txt',
        pattern: '/workspace/caf\u00e9/**',
      }),
    ).toBe(false);
  });

  test('does not let NFKC folding turn fullwidth characters into glob wildcards or path separators', () => {
    const fullwidthWorkDirGlob = expandPolicyGlobPattern({
      pattern: '$WORKDIR/secret.txt',
      workDir: '/workspace/a\uff0ab\uff0fc',
    })!;
    expect(
      matchPosixGlob({
        path: '/workspace/a\uff0ab\uff0fc/SECRET.TXT',
        pattern: fullwidthWorkDirGlob,
        caseInsensitive: true,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/axb/c/SECRET.TXT',
        pattern: fullwidthWorkDirGlob,
        caseInsensitive: true,
      }),
    ).toBe(false);
    expect(
      matchPosixGlob({
        path: '/workspace/axb\uff0fc/SECRET.TXT',
        pattern: fullwidthWorkDirGlob,
        caseInsensitive: true,
      }),
    ).toBe(false);

    expect(
      matchPosixGlob({
        path: '/workspace/foo\uff0fAGENTS.md',
        pattern: '/**/AGENTS.md',
        caseInsensitive: true,
      }),
    ).toBe(false);
  });

  test('matches root, wildcards, and newlines without catastrophic backtracking', () => {
    expect(matchPosixGlob({ path: '/', pattern: '/' })).toBe(true);
    expect(matchPosixGlob({ path: '/a', pattern: '/' })).toBe(false);
    expect(matchPosixGlob({ path: '/.env', pattern: '/.env' })).toBe(true);
    expect(matchPosixGlob({ path: '/workspace/.env', pattern: '/.env' })).toBe(
      false,
    );
    expect(matchPosixGlob({ path: '/work/a', pattern: '/work/?' })).toBe(true);
    expect(matchPosixGlob({ path: '/work//', pattern: '/work/?' })).toBe(false);
    expect(
      matchPosixGlob({ path: '/work/dir\nname/.env', pattern: '/**/.env*' }),
    ).toBe(true);

    const adversarialPath = `${'/a'.repeat(2000)}/c`;
    const start = performance.now();
    expect(
      matchPosixGlob({
        path: adversarialPath,
        pattern: '/**/**/**/**/**/a*a*a*a*a*a*a*b',
      }),
    ).toBe(false);
    expect(
      matchPosixGlob({
        path: `${'/a'.repeat(2000)}/x`,
        pattern: '/**/.agents/**',
      }),
    ).toBe(false);
    expect(performance.now() - start).toBeLessThan(250);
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
