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
        path: '/workspace/app/a.env',
        pattern: '/workspace/app/[A-Z].env',
        caseInsensitive: true,
      }),
    ).toBe(true);
    expect(
      matchPosixGlob({
        path: '/workspace/app/A.env',
        pattern: '/workspace/app/[^a-z].env',
        caseInsensitive: true,
      }),
    ).toBe(false);
  });
});
