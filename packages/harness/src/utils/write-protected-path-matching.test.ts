import { describe, expect, it } from 'vitest';
import { matchesWriteProtectedPath } from './write-protected-path-matching';

describe('filesystem-aware write protection matching', () => {
  it.each([
    {
      name: 'same object',
      protectedIdentity: '1:2',
      targetIdentity: '1:2',
      expected: true,
    },
    {
      name: 'different inodes',
      protectedIdentity: '1:2',
      targetIdentity: '1:3',
      expected: false,
    },
    {
      name: 'different devices',
      protectedIdentity: '1:2',
      targetIdentity: '2:2',
      expected: false,
    },
    {
      name: 'both missing',
      protectedIdentity: null,
      targetIdentity: null,
      expected: true,
    },
    {
      name: 'only target has no identity for case variants',
      protectedIdentity: '1:2',
      targetIdentity: null,
      expected: true,
    },
    {
      name: 'only protected path has no identity for case variants',
      protectedIdentity: null,
      targetIdentity: '1:2',
      expected: true,
    },
  ])('$name', ({ protectedIdentity, targetIdentity, expected }) => {
    expect(
      matchesWriteProtectedPath({
        targets: [{ path: '/work/MCP.JSON', isMultiLinkFile: false }],
        protectedPaths: ['/work/mcp.json'],
        anyProtectedPathExists: true,
        pathIdentities: new Map([
          ['/work/mcp.json', protectedIdentity],
          ['/work/MCP.JSON', targetIdentity],
        ]),
      }),
    ).toBe(expected);
  });

  it.each([
    ['/work/.github', '/work/.GITHUB/new.json'],
    ['/work/.github/mcp.json', '/work/.GITHUB'],
    ['/work/caf\u00e9', '/work/cafe\u0301/new.json'],
    ['/work/Straße', '/work/STRASSE/new.json'],
  ])(
    'matches filesystem-equivalent ancestors in %s and %s',
    (protectedPath, targetPath) => {
      const protectedPrefix = protectedPath.split('/').slice(0, 3).join('/');
      const targetPrefix = targetPath.split('/').slice(0, 3).join('/');
      expect(
        matchesWriteProtectedPath({
          targets: [{ path: targetPath, isMultiLinkFile: false }],
          protectedPaths: [protectedPath],
          anyProtectedPathExists: true,
          pathIdentities: new Map([
            [protectedPrefix, '1:9007199254740993'],
            [targetPrefix, '1:9007199254740993'],
          ]),
        }),
      ).toBe(true);
    },
  );

  it('requires approval when identity inspection is incomplete', () => {
    expect(
      matchesWriteProtectedPath({
        targets: [{ path: '/work/MCP.JSON', isMultiLinkFile: false }],
        protectedPaths: ['/work/mcp.json'],
        anyProtectedPathExists: true,
        pathIdentities: new Map([['/work/mcp.json', '1:2']]),
      }),
    ).toBe(true);
  });

  it('keeps segment boundaries when identities are unavailable', () => {
    expect(
      matchesWriteProtectedPath({
        targets: [{ path: '/work/notes.md', isMultiLinkFile: false }],
        protectedPaths: ['/work/.agents/skills'],
        anyProtectedPathExists: true,
        pathIdentities: new Map([
          ['/work/.agents', null],
          ['/work/notes.md', null],
        ]),
      }),
    ).toBe(false);
  });

  it('keeps segment boundaries for missing names', () => {
    expect(
      matchesWriteProtectedPath({
        targets: [{ path: '/work/.CLAUDE-other/file', isMultiLinkFile: false }],
        protectedPaths: ['/work/.claude'],
        anyProtectedPathExists: false,
        pathIdentities: new Map([
          ['/work/.claude', null],
          ['/work/.CLAUDE-other', null],
        ]),
      }),
    ).toBe(false);
  });
});
