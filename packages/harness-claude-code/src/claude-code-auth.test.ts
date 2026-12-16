import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Log,
  type HarnessV2LogAdapterEvent,
  type HarnessV2ScopedSandboxSession,
} from '@ai-sdk/harness';
import { isSandboxCredentialPlaceholder } from '@ai-sdk/harness/utils';
import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  CLAUDE_CODE_AUTHENTICATION,
  CLAUDE_CODE_CREDENTIAL_EVENT_TYPE,
  createClaudeCodeHostUserStore,
  prepareClaudeCodeSandboxAuth,
} from './claude-code-auth';
import { createClaudeCode } from './claude-code-harness';

function createFakeLog(): {
  log: HarnessV2Log;
  adapterEvents: HarnessV2LogAdapterEvent[];
} {
  const adapterEvents: HarnessV2LogAdapterEvent[] = [];
  const log = {
    append: vi.fn(async (event: HarnessV2LogAdapterEvent) => {
      if (adapterEvents.some(existing => existing.id === event.id)) {
        return false;
      }
      adapterEvents.push(event);
      return true;
    }),
    getAdapterEvents: (query?: { type?: string }) =>
      adapterEvents.filter(
        event => query?.type == null || event.type === query.type,
      ),
  };
  return {
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial log for unit tests.
    log: log as unknown as HarnessV2Log,
    adapterEvents,
  };
}

function createFakeNetworkSandbox() {
  const addRequestTransformations = vi.fn(async () => {});
  return {
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox for unit tests.
    sandboxSession: {
      addRequestTransformations,
    } as unknown as HarnessV2ScopedSandboxSession,
    addRequestTransformations,
  };
}

describe('CLAUDE_CODE_AUTHENTICATION', () => {
  test('is attached to createClaudeCode() and declares direct and login providers', () => {
    const harness = createClaudeCode();
    expect(harness.authentication).toBe(CLAUDE_CODE_AUTHENTICATION);
    expect(CLAUDE_CODE_AUTHENTICATION.direct).toEqual({
      providers: {
        anthropic: {
          apiKeyEnvVars: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
          extraEnvVars: ['ANTHROPIC_BASE_URL'],
        },
      },
      defaultProvider: 'anthropic',
    });
    expect(CLAUDE_CODE_AUTHENTICATION.login?.defaultProvider).toBe('claude');
    const claudeLogin = CLAUDE_CODE_AUTHENTICATION.login?.providers.claude;
    expect(claudeLogin?.envVars).toEqual(['CLAUDE_CODE_OAUTH_JSON']);
    expect(claudeLogin?.oauth).toEqual({
      tokenUrl: 'https://platform.claude.com/v1/oauth/token',
      clientId: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
      requestFormat: 'json',
    });
    expect(claudeLogin?.hostUserStore).toBeDefined();
  });

  test('decodeEnv accepts nested claudeAiOauth shape and top-level shape', () => {
    const decodeEnv =
      CLAUDE_CODE_AUTHENTICATION.login!.providers.claude.decodeEnv;

    expect(
      decodeEnv({
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            claudeAiOauth: {
              accessToken: 'nested-access',
              refreshToken: 'nested-refresh',
              expiresAt: 1700000000000,
            },
          }),
        },
      }),
    ).toEqual({
      accessToken: 'nested-access',
      refreshToken: 'nested-refresh',
      expiresAt: 1700000000000,
    });

    expect(
      decodeEnv({
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'top-access',
            refreshToken: 'top-refresh',
            expiresAt: 1700000001000,
          }),
        },
      }),
    ).toEqual({
      accessToken: 'top-access',
      refreshToken: 'top-refresh',
      expiresAt: 1700000001000,
    });

    expect(
      decodeEnv({
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'only-access',
          }),
        },
      }),
    ).toEqual({ accessToken: 'only-access' });

    expect(decodeEnv({ env: {} })).toBeUndefined();
    expect(
      decodeEnv({ env: { CLAUDE_CODE_OAUTH_JSON: 'not-json' } }),
    ).toBeUndefined();
    expect(
      decodeEnv({ env: { CLAUDE_CODE_OAUTH_JSON: JSON.stringify({}) } }),
    ).toBeUndefined();
  });

  test('encodeEnv emits { claudeAiOauth: ... } JSON and round-trips through decodeEnv', () => {
    const provider = CLAUDE_CODE_AUTHENTICATION.login!.providers.claude;
    const token = {
      accessToken: 'tok-access',
      refreshToken: 'tok-refresh',
      expiresAt: 1700000005000,
    };
    const encoded = provider.encodeEnv!({ token });
    expect(Object.keys(encoded)).toEqual(['CLAUDE_CODE_OAUTH_JSON']);
    expect(JSON.parse(encoded.CLAUDE_CODE_OAUTH_JSON)).toEqual({
      claudeAiOauth: token,
    });
    expect(provider.decodeEnv({ env: encoded })).toEqual(token);
  });
});

describe('createClaudeCodeHostUserStore', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })),
    );
  });

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'claude-code-auth-test-'));
    tempDirs.push(dir);
    return dir;
  }

  test('reads and atomically writes .credentials.json in CLAUDE_CONFIG_DIR with mode 0o600', async () => {
    const configDir = await createTempDir();
    const credentialPath = join(configDir, '.credentials.json');
    await writeFile(
      credentialPath,
      JSON.stringify({
        otherField: 'preserve-me',
        claudeAiOauth: {
          accessToken: 'initial-access',
          refreshToken: 'initial-refresh',
          expiresAt: 1000,
          subscriptionType: 'pro',
        },
      }),
      { mode: 0o600 },
    );

    const store = createClaudeCodeHostUserStore({ platform: 'linux' });
    const env = { CLAUDE_CONFIG_DIR: configDir };

    expect(await store.read({ env })).toEqual({
      accessToken: 'initial-access',
      refreshToken: 'initial-refresh',
      expiresAt: 1000,
    });

    await store.write!({
      env,
      token: {
        accessToken: 'refreshed-access',
        refreshToken: 'refreshed-refresh',
        expiresAt: 2000,
      },
    });

    const writtenText = await readFile(credentialPath, 'utf8');
    expect(JSON.parse(writtenText)).toEqual({
      otherField: 'preserve-me',
      claudeAiOauth: {
        accessToken: 'refreshed-access',
        refreshToken: 'refreshed-refresh',
        expiresAt: 2000,
        subscriptionType: 'pro',
      },
    });

    const fileStat = await stat(credentialPath);
    expect(fileStat.mode & 0o777).toBe(0o600);
  });

  test('falls back to macOS Keychain for default ~/.claude directory on darwin', async () => {
    const homeDir = await createTempDir();
    let keychainPayload = JSON.stringify({
      claudeAiOauth: {
        accessToken: 'keychain-access',
        refreshToken: 'keychain-refresh',
        expiresAt: 5000,
        scopes: ['user:inference'],
      },
    });

    const readKeychainPassword = vi.fn(async () => keychainPayload);
    const writeKeychainPassword = vi.fn(
      async ({ password }: { password: string }) => {
        keychainPayload = password;
      },
    );

    const store = createClaudeCodeHostUserStore({
      homeDirectory: homeDir,
      platform: 'darwin',
      readKeychainPassword,
      writeKeychainPassword,
    });

    const env = { USER: 'alice' };
    expect(await store.read({ env })).toEqual({
      accessToken: 'keychain-access',
      refreshToken: 'keychain-refresh',
      expiresAt: 5000,
    });
    expect(readKeychainPassword).toHaveBeenCalledWith({
      service: 'Claude Code-credentials',
      account: 'alice',
    });

    await store.write!({
      env,
      token: {
        accessToken: 'new-keychain-access',
        refreshToken: 'new-keychain-refresh',
        expiresAt: 9000,
      },
    });
    expect(writeKeychainPassword).toHaveBeenCalledTimes(1);
    expect(JSON.parse(keychainPayload)).toEqual({
      claudeAiOauth: {
        accessToken: 'new-keychain-access',
        refreshToken: 'new-keychain-refresh',
        expiresAt: 9000,
        scopes: ['user:inference'],
      },
    });
  });

  test('does not fall back to macOS Keychain when CLAUDE_CONFIG_DIR is overridden', async () => {
    const homeDir = await createTempDir();
    const customConfigDir = await createTempDir();
    const readKeychainPassword = vi.fn(async () =>
      JSON.stringify({ claudeAiOauth: { accessToken: 'should-not-be-read' } }),
    );

    const store = createClaudeCodeHostUserStore({
      homeDirectory: homeDir,
      platform: 'darwin',
      readKeychainPassword,
    });

    expect(
      await store.read({ env: { CLAUDE_CONFIG_DIR: customConfigDir } }),
    ).toBeUndefined();
    expect(readKeychainPassword).not.toHaveBeenCalled();
  });
});

describe('prepareClaudeCodeSandboxAuth', () => {
  test('configures x-api-key transform and ANTHROPIC_API_KEY placeholder for ai-gateway', async () => {
    const { log, adapterEvents } = createFakeLog();
    const { sandboxSession, addRequestTransformations } =
      createFakeNetworkSandbox();

    const env = await prepareClaudeCodeSandboxAuth({
      sandboxSession,
      log,
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'vck-real-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });

    expect(env.ANTHROPIC_BASE_URL).toBe('https://ai-gateway.vercel.sh');
    expect(isSandboxCredentialPlaceholder(env.ANTHROPIC_API_KEY)).toBe(true);
    expect(adapterEvents).toHaveLength(1);
    expect(adapterEvents[0].type).toBe(CLAUDE_CODE_CREDENTIAL_EVENT_TYPE);

    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'ai-gateway.vercel.sh',
            headers: [
              {
                key: { exact: 'x-api-key' },
                value: { exact: env.ANTHROPIC_API_KEY },
              },
            ],
          },
          transform: {
            headers: { 'x-api-key': 'vck-real-key' },
          },
        },
      ],
    });

    const envSecond = await prepareClaudeCodeSandboxAuth({
      sandboxSession,
      log,
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'vck-real-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });
    expect(envSecond.ANTHROPIC_API_KEY).toBe(env.ANTHROPIC_API_KEY);
  });

  test('configures x-api-key transform for direct mode with ANTHROPIC_API_KEY', async () => {
    const { log } = createFakeLog();
    const { sandboxSession, addRequestTransformations } =
      createFakeNetworkSandbox();

    const env = await prepareClaudeCodeSandboxAuth({
      sandboxSession,
      log,
      authentication: {
        mode: 'direct',
        provider: 'anthropic',
        apiKey: 'sk-ant-real',
        env: {
          ANTHROPIC_API_KEY: 'sk-ant-real',
          ANTHROPIC_BASE_URL: 'https://proxy.example.com',
        },
      },
    });

    expect(env.ANTHROPIC_BASE_URL).toBe('https://proxy.example.com');
    expect(isSandboxCredentialPlaceholder(env.ANTHROPIC_API_KEY)).toBe(true);
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'proxy.example.com',
            headers: [
              {
                key: { exact: 'x-api-key' },
                value: { exact: env.ANTHROPIC_API_KEY },
              },
            ],
          },
          transform: {
            headers: { 'x-api-key': 'sk-ant-real' },
          },
        },
      ],
    });
  });

  test('configures Bearer transform and ANTHROPIC_AUTH_TOKEN placeholder for direct mode without ANTHROPIC_API_KEY', async () => {
    const { log } = createFakeLog();
    const { sandboxSession, addRequestTransformations } =
      createFakeNetworkSandbox();

    const env = await prepareClaudeCodeSandboxAuth({
      sandboxSession,
      log,
      authentication: {
        mode: 'direct',
        provider: 'anthropic',
        apiKey: 'bearer-real-token',
        env: {
          ANTHROPIC_AUTH_TOKEN: 'bearer-real-token',
        },
      },
    });

    expect(env.ANTHROPIC_BASE_URL).toBe('https://api.anthropic.com');
    expect(isSandboxCredentialPlaceholder(env.ANTHROPIC_AUTH_TOKEN)).toBe(true);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'api.anthropic.com',
            headers: [
              {
                key: { exact: 'Authorization' },
                value: { exact: `Bearer ${env.ANTHROPIC_AUTH_TOKEN}` },
              },
            ],
          },
          transform: {
            headers: { Authorization: 'Bearer bearer-real-token' },
          },
        },
      ],
    });
  });

  test('configures Bearer transform and CLAUDE_CODE_OAUTH_TOKEN placeholder for login mode', async () => {
    const { log } = createFakeLog();
    const { sandboxSession, addRequestTransformations } =
      createFakeNetworkSandbox();

    const env = await prepareClaudeCodeSandboxAuth({
      sandboxSession,
      log,
      authentication: {
        mode: 'login',
        provider: 'claude',
        token: {
          accessToken: 'oauth-real-access',
          refreshToken: 'oauth-real-refresh',
          expiresAt: 1700000000000,
        },
      },
    });

    expect(env.ANTHROPIC_BASE_URL).toBe('https://api.anthropic.com');
    expect(isSandboxCredentialPlaceholder(env.CLAUDE_CODE_OAUTH_TOKEN)).toBe(
      true,
    );
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(addRequestTransformations).toHaveBeenCalledWith({
      transformations: [
        {
          match: {
            host: 'api.anthropic.com',
            headers: [
              {
                key: { exact: 'Authorization' },
                value: { exact: `Bearer ${env.CLAUDE_CODE_OAUTH_TOKEN}` },
              },
            ],
          },
          transform: {
            headers: { Authorization: 'Bearer oauth-real-access' },
          },
        },
      ],
    });
  });

  test('throws HarnessCapabilityUnsupportedError when sandbox lacks request transformations', async () => {
    const { log } = createFakeLog();
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox for unit tests.
    const sandboxWithoutNetwork = {
      addRequestTransformations: vi.fn(async () => {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox request transformations',
        });
      }),
    } as unknown as HarnessV2ScopedSandboxSession;

    await expect(
      prepareClaudeCodeSandboxAuth({
        sandboxSession: sandboxWithoutNetwork,
        log,
        authentication: {
          mode: 'ai-gateway',
          apiKey: 'vck-real-key',
          baseUrl: 'https://ai-gateway.vercel.sh',
        },
      }),
    ).rejects.toThrow(HarnessCapabilityUnsupportedError);
  });

  test('rethrows InvalidArgumentError from addRequestTransformations without wrapping', async () => {
    const { log } = createFakeLog();
    const policyConflict = new InvalidArgumentError({
      argument: 'transformations',
      message: 'conflicting network policy',
    });
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox for unit tests.
    const sandboxWithConflict = {
      addRequestTransformations: vi.fn(async () => {
        throw policyConflict;
      }),
    } as unknown as HarnessV2ScopedSandboxSession;

    await expect(
      prepareClaudeCodeSandboxAuth({
        sandboxSession: sandboxWithConflict,
        log,
        authentication: {
          mode: 'ai-gateway',
          apiKey: 'vck-real-key',
          baseUrl: 'https://ai-gateway.vercel.sh',
        },
      }),
    ).rejects.toBe(policyConflict);
  });
});
