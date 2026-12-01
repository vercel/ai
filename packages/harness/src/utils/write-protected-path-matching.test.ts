import { describe, expect, it } from 'vitest';
import {
  isInsideWriteProtectionPath,
  matchesWriteProtectedPath,
} from './write-protected-path-matching';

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

  it.each([
    {
      equivalence: 'canonically equivalent',
      protectedPath: '/work/caf\u00e9',
      variantPath: '/work/cafe\u0301',
    },
    {
      equivalence: 'case-folded',
      protectedPath: '/work/Straße',
      variantPath: '/work/STRASSE',
    },
    {
      equivalence: 'compatibility-equivalent',
      protectedPath: '/work/.claude',
      variantPath: '/work/.\uff43\uff4c\uff41\uff55\uff44\uff45',
    },
    {
      equivalence: 'ignorable-character',
      protectedPath: '/work/.claude',
      variantPath: '/work/.cla\u200cude',
    },
  ])(
    'matches a $equivalence variant of a missing name',
    ({ protectedPath, variantPath }) => {
      expect(
        matchesWriteProtectedPath({
          targets: [
            { path: `${variantPath}/new.json`, isMultiLinkFile: false },
          ],
          protectedPaths: [protectedPath],
          anyProtectedPathExists: false,
          pathIdentities: new Map([
            [protectedPath, null],
            [variantPath, null],
          ]),
        }),
      ).toBe(true);
    },
  );

  it.each([
    {
      name: 'a new non-ASCII file',
      target: '/work/r\u00e9sum\u00e9.md',
      identity: null,
    },
    {
      name: 'a new non-Latin file',
      target: '/work/新文件.txt',
      identity: null,
    },
    {
      name: 'a file in a new non-ASCII directory',
      target: '/work/caf\u00e9/notes.md',
      identity: null,
    },
    {
      name: 'an existing non-ASCII file',
      target: '/work/na\u00efve.md',
      identity: '1:2',
    },
  ])(
    'distinguishes $name from a missing protected path',
    ({ target, identity }) => {
      const targetPrefix = target.split('/').slice(0, 3).join('/');
      expect(
        matchesWriteProtectedPath({
          targets: [{ path: target, isMultiLinkFile: false }],
          protectedPaths: ['/work/.claude'],
          anyProtectedPathExists: false,
          pathIdentities: new Map([
            ['/work/.claude', null],
            [targetPrefix, identity],
          ]),
        }),
      ).toBe(false);
    },
  );

  it('matches two different missing non-ASCII names', () => {
    // Case-insensitive HFS+ treats U+10A0 and U+10D0 as one name, while
    // current Unicode case folding keeps them apart.
    expect(
      matchesWriteProtectedPath({
        targets: [{ path: '/work/\u10d0/new.json', isMultiLinkFile: false }],
        protectedPaths: ['/work/\u10a0'],
        anyProtectedPathExists: false,
        pathIdentities: new Map([
          ['/work/\u10a0', null],
          ['/work/\u10d0', null],
        ]),
      }),
    ).toBe(true);
  });

  it('keeps a non-ASCII working directory ambiguous when choosing symlink targets to scan', () => {
    expect(
      isInsideWriteProtectionPath({
        parent: '/tmp/w\u00f6rk',
        candidate: '/tmp/shared',
      }),
    ).toBe(true);
  });
});
