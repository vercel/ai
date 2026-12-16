import type * as NodeChildProcess from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createClaudeCodeSubscriptionRequestTransformations,
  readClaudeCodeSubscription,
} from './claude-code-subscription';

const mocks = vi.hoisted(() => ({
  execFileAsync: vi.fn(),
  execFileSync: vi.fn(),
}));

vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof NodeChildProcess>();
  const execFile = Object.assign(vi.fn(), {
    [Symbol.for('nodejs.util.promisify.custom')]: mocks.execFileAsync,
  });
  return { ...actual, execFile, execFileSync: mocks.execFileSync };
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('readClaudeCodeSubscription', () => {
  it('falls back to macOS Keychain when the credential file has no Claude OAuth credential', async () => {
    const homeDirectory = await mkdtemp(join(tmpdir(), 'claude-home-'));
    const configDirectory = join(homeDirectory, '.claude');
    await mkdir(configDirectory, { recursive: true });
    await writeFile(
      join(configDirectory, '.credentials.json'),
      JSON.stringify({ mcpOAuth: {} }),
    );
    mocks.execFileAsync.mockResolvedValue({
      stdout: JSON.stringify({
        claudeAiOauth: {
          accessToken: 'keychain-access-token',
          refreshToken: 'keychain-refresh-token',
          expiresAt: Date.now() + 60 * 60 * 1000,
        },
      }),
      stderr: '',
    });

    await expect(
      readClaudeCodeSubscription({
        env: {},
        homeDirectory,
        platform: 'darwin',
      }),
    ).resolves.toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'keychain-access-token',
      ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
    });
    expect(mocks.execFileAsync).toHaveBeenCalledTimes(1);
  });

  // Claude Code stores its macOS Keychain item under the account
  // `claude-code-user`, in a service named `Claude Code-credentials`, plus
  // `-<first 8 hex chars of sha256(CLAUDE_CONFIG_DIR)>` when that is set.
  function mockKeychainItem({
    service,
    account,
  }: {
    service: string;
    account: string;
  }) {
    mocks.execFileAsync.mockImplementation(
      async (_command: string, args: string[]) => {
        if (
          args[args.indexOf('-s') + 1] !== service ||
          args[args.indexOf('-a') + 1] !== account
        ) {
          throw new Error('The specified item could not be found.');
        }
        return {
          stdout: JSON.stringify({
            claudeAiOauth: {
              accessToken: 'keychain-access-token',
              refreshToken: 'keychain-refresh-token',
              expiresAt: Date.now() + 60 * 60 * 1000,
            },
          }),
          stderr: '',
        };
      },
    );
  }

  it('reads the macOS Keychain item Claude Code stores under the claude-code-user account', async () => {
    const homeDirectory = await mkdtemp(join(tmpdir(), 'claude-home-'));
    vi.stubEnv('USER', 'someone');
    mockKeychainItem({
      service: 'Claude Code-credentials',
      account: 'claude-code-user',
    });

    try {
      await expect(
        readClaudeCodeSubscription({
          env: {},
          homeDirectory,
          platform: 'darwin',
        }),
      ).resolves.toMatchObject({
        CLAUDE_CODE_OAUTH_TOKEN: 'keychain-access-token',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('still reads a Keychain item stored under the login user name', async () => {
    const homeDirectory = await mkdtemp(join(tmpdir(), 'claude-home-'));
    vi.stubEnv('USER', 'someone');
    mockKeychainItem({
      service: 'Claude Code-credentials',
      account: 'someone',
    });

    try {
      await expect(
        readClaudeCodeSubscription({
          env: {},
          homeDirectory,
          platform: 'darwin',
        }),
      ).resolves.toMatchObject({
        CLAUDE_CODE_OAUTH_TOKEN: 'keychain-access-token',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('writes refreshed tokens back to the Keychain account they were read from', async () => {
    const homeDirectory = await mkdtemp(join(tmpdir(), 'claude-home-'));
    vi.stubEnv('USER', 'someone');
    mocks.execFileAsync.mockImplementation(
      async (_command: string, args: string[]) => {
        if (args[args.indexOf('-a') + 1] !== 'claude-code-user') {
          throw new Error('The specified item could not be found.');
        }
        return {
          stdout: JSON.stringify({
            claudeAiOauth: {
              accessToken: 'expiring-access-token',
              refreshToken: 'keychain-refresh-token',
              expiresAt: Date.now(),
            },
          }),
          stderr: '',
        };
      },
    );
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: 'refreshed-access-token',
            refresh_token: 'rotated-refresh-token',
            expires_in: 3600,
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    );

    try {
      await expect(
        readClaudeCodeSubscription({
          env: {},
          homeDirectory,
          platform: 'darwin',
          fetch,
        }),
      ).resolves.toMatchObject({
        CLAUDE_CODE_OAUTH_TOKEN: 'refreshed-access-token',
      });
    } finally {
      vi.unstubAllEnvs();
    }
    const [, writeArgs] = mocks.execFileSync.mock.calls[0];
    expect(writeArgs[writeArgs.indexOf('-s') + 1]).toBe(
      'Claude Code-credentials',
    );
    expect(writeArgs[writeArgs.indexOf('-a') + 1]).toBe('claude-code-user');
  });

  it('reads the Keychain item for a custom CLAUDE_CONFIG_DIR', async () => {
    const homeDirectory = await mkdtemp(join(tmpdir(), 'claude-home-'));
    mockKeychainItem({
      // sha256('/Users/me/.claude-work') starts with 1e91dd84
      service: 'Claude Code-credentials-1e91dd84',
      account: 'claude-code-user',
    });

    await expect(
      readClaudeCodeSubscription({
        env: { CLAUDE_CONFIG_DIR: '/Users/me/.claude-work' },
        homeDirectory,
        platform: 'darwin',
      }),
    ).resolves.toMatchObject({
      CLAUDE_CODE_OAUTH_TOKEN: 'keychain-access-token',
    });
  });
});

describe('createClaudeCodeSubscriptionRequestTransformations', () => {
  it('replaces only the OAuth authorization header', () => {
    expect(
      createClaudeCodeSubscriptionRequestTransformations({
        env: {
          CLAUDE_CODE_OAUTH_TOKEN: 'host-access-token',
          ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
        },
        sandboxEnv: {
          CLAUDE_CODE_OAUTH_TOKEN: 'sandbox-placeholder',
          ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
        },
        auth: 'direct',
      }),
    ).toEqual([
      {
        match: {
          host: 'api.anthropic.com',
          headers: [
            {
              key: { exact: 'Authorization' },
              value: { exact: 'Bearer sandbox-placeholder' },
            },
          ],
        },
        transform: {
          headers: {
            Authorization: 'Bearer host-access-token',
          },
        },
      },
    ]);
  });
});
