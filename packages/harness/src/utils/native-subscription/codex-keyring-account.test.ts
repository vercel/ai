import type * as NodeFsPromises from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCodexKeyringAccount,
  toRustCanonicalPath,
} from './codex-keyring-account';

const mocks = vi.hoisted(() => ({
  realpath: vi.fn(),
}));

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof NodeFsPromises>();
  return { ...actual, realpath: mocks.realpath };
});

beforeEach(() => {
  mocks.realpath.mockReset();
});

describe('toRustCanonicalPath', () => {
  it('adds the extended-length prefix to Windows drive paths', () => {
    expect(
      toRustCanonicalPath({ path: 'C:\\Users\\me\\.codex', platform: 'win32' }),
    ).toBe('\\\\?\\C:\\Users\\me\\.codex');
  });

  it('uses the UNC extended-length prefix for Windows network paths', () => {
    expect(
      toRustCanonicalPath({
        path: '\\\\server\\share\\.codex',
        platform: 'win32',
      }),
    ).toBe('\\\\?\\UNC\\server\\share\\.codex');
  });

  it('keeps Windows paths that already have the prefix', () => {
    expect(
      toRustCanonicalPath({
        path: '\\\\?\\C:\\Users\\me\\.codex',
        platform: 'win32',
      }),
    ).toBe('\\\\?\\C:\\Users\\me\\.codex');
  });

  it('keeps paths unchanged on macOS and Linux', () => {
    expect(
      toRustCanonicalPath({ path: '/Users/me/.codex', platform: 'darwin' }),
    ).toBe('/Users/me/.codex');
    expect(
      toRustCanonicalPath({ path: '/home/me/.codex', platform: 'linux' }),
    ).toBe('/home/me/.codex');
  });
});

describe('getCodexKeyringAccount', () => {
  // Expected values are `cli|` + sha256(path)[0..16] of the path Codex's
  // `compute_store_key` hashes after Rust's `std::fs::canonicalize`.
  it('hashes the extended-length path on Windows', async () => {
    mocks.realpath.mockResolvedValue('C:\\Users\\me\\.codex');

    await expect(
      getCodexKeyringAccount({
        codexHome: 'C:\\Users\\me\\.codex',
        platform: 'win32',
      }),
    ).resolves.toBe('cli|93acf8a92121eb34');
  });

  it('hashes the UNC extended-length path for Windows network homes', async () => {
    mocks.realpath.mockResolvedValue('\\\\server\\share\\.codex');

    await expect(
      getCodexKeyringAccount({
        codexHome: '\\\\server\\share\\.codex',
        platform: 'win32',
      }),
    ).resolves.toBe('cli|7406cbb9491fd163');
  });

  it('hashes the resolved path unchanged on macOS', async () => {
    mocks.realpath.mockResolvedValue('/Users/me/.codex');

    await expect(
      getCodexKeyringAccount({
        codexHome: '/Users/me/.codex',
        platform: 'darwin',
      }),
    ).resolves.toBe('cli|01a08c84bee1350d');
  });

  it('hashes the unresolved path when the home directory cannot be resolved', async () => {
    mocks.realpath.mockRejectedValue(
      Object.assign(new Error('missing'), { code: 'ENOENT' }),
    );

    await expect(
      getCodexKeyringAccount({
        codexHome: 'C:\\missing\\.codex',
        platform: 'win32',
      }),
    ).resolves.toBe('cli|3db8c486dc41d27a');
  });
});
