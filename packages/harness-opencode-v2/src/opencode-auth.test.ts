import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  createOpenCodeHostUserStore,
  OPENCODE_AUTHENTICATION_CONFIG,
  resolveOpenCodeAuthJsonPaths,
} from './opencode-auth';
import {
  createOpenCodeModelRuntime,
  toOpenCodeModelId,
} from './opencode-model-runtime';

describe('OPENCODE_AUTHENTICATION_CONFIG', () => {
  test('declares direct providers with exact V1 env vars and anthropic default', () => {
    const direct = OPENCODE_AUTHENTICATION_CONFIG.direct;
    expect(direct).toBeDefined();
    expect(direct?.defaultProvider).toBe('anthropic');
    expect(direct?.providers).toEqual({
      anthropic: {
        apiKeyEnvVars: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
        extraEnvVars: ['ANTHROPIC_BASE_URL'],
      },
      openai: {
        apiKeyEnvVars: ['OPENAI_API_KEY'],
        extraEnvVars: [
          'OPENAI_BASE_URL',
          'OPENAI_ORGANIZATION',
          'OPENAI_PROJECT',
        ],
      },
      google: {
        apiKeyEnvVars: ['GOOGLE_GENERATIVE_AI_API_KEY'],
      },
      xai: {
        apiKeyEnvVars: ['XAI_API_KEY'],
        extraEnvVars: ['XAI_BASE_URL'],
      },
      'github-copilot': {
        apiKeyEnvVars: ['GITHUB_COPILOT_TOKEN', 'GITHUB_TOKEN'],
      },
      poe: {
        apiKeyEnvVars: ['POE_API_KEY'],
      },
      'opencode-go': {
        apiKeyEnvVars: ['OPENCODE_API_KEY'],
      },
      gitlab: {
        apiKeyEnvVars: ['GITLAB_TOKEN'],
        extraEnvVars: ['GITLAB_INSTANCE_URL'],
      },
    });
  });

  test('declares login providers with OPENCODE_AUTH_CONTENT and exact OAuth configs', async () => {
    const login = OPENCODE_AUTHENTICATION_CONFIG.login;
    expect(login).toBeDefined();
    expect(Object.keys(login!.providers)).toEqual([
      'openai',
      'xai',
      'github-copilot',
      'poe',
      'opencode-go',
      'gitlab',
    ]);

    for (const providerSpec of Object.values(login!.providers)) {
      expect(providerSpec.envVars).toEqual(['OPENCODE_AUTH_CONTENT']);
      expect(providerSpec.hostUserStore).toBeDefined();
    }

    expect(login!.providers.openai.oauth).toEqual({
      tokenUrl: 'https://auth.openai.com/oauth/token',
      clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
      requestFormat: 'json',
    });

    expect(login!.providers.xai.oauth).toEqual({
      tokenUrl: 'https://auth.x.ai/oauth2/token',
      clientId: 'b1a00492-073a-47ea-816f-4c329264a828',
      requestFormat: 'form',
    });

    const gitlabOAuth = login!.providers.gitlab.oauth;
    expect(gitlabOAuth).toBeDefined();
    expect(gitlabOAuth?.requestFormat).toBe('form');
    expect(typeof gitlabOAuth?.tokenUrl).toBe('function');
    expect(typeof gitlabOAuth?.clientId).toBe('function');

    if (typeof gitlabOAuth?.tokenUrl === 'function') {
      expect(
        await gitlabOAuth.tokenUrl({
          token: { accessToken: 'tok' },
          fetch: globalThis.fetch,
        }),
      ).toBe('https://gitlab.com/oauth/token');
      expect(
        await gitlabOAuth.tokenUrl({
          token: {
            accessToken: 'tok',
            metadata: { enterpriseUrl: 'https://git.corp.example///' },
          },
          fetch: globalThis.fetch,
        }),
      ).toBe('https://git.corp.example/oauth/token');
    }

    if (typeof gitlabOAuth?.clientId === 'function') {
      expect(
        gitlabOAuth.clientId({
          token: { accessToken: 'tok' },
          env: {},
        }),
      ).toBe(
        '1d89f9fdb23ee96d4e603201f6861dab6e143c5c3c00469a018a2d94bdc03d4e',
      );
      expect(
        gitlabOAuth.clientId({
          token: { accessToken: 'tok' },
          env: { GITLAB_OAUTH_CLIENT_ID: 'custom-client-id' },
        }),
      ).toBe('custom-client-id');
    }

    expect(login!.providers['github-copilot'].oauth).toBeUndefined();
    expect(login!.providers.poe.oauth).toBeUndefined();
    expect(login!.providers['opencode-go'].oauth).toBeUndefined();
  });

  test('decodes and encodes OPENCODE_AUTH_CONTENT for each login provider', () => {
    const providers = OPENCODE_AUTHENTICATION_CONFIG.login!.providers;

    const openaiToken = providers.openai.decodeEnv({
      env: {
        OPENCODE_AUTH_CONTENT: JSON.stringify({
          openai: {
            type: 'oauth',
            access: 'oa-access',
            refresh: 'oa-refresh',
            expires: 1700000000000,
            accountId: 'acct_123',
          },
        }),
      },
    });
    expect(openaiToken).toEqual({
      accessToken: 'oa-access',
      refreshToken: 'oa-refresh',
      expiresAt: 1700000000000,
      metadata: { accountId: 'acct_123' },
    });
    expect(
      JSON.parse(
        providers.openai.encodeEnv!({ token: openaiToken! })
          .OPENCODE_AUTH_CONTENT,
      ),
    ).toEqual({
      openai: {
        type: 'oauth',
        access: 'oa-access',
        refresh: 'oa-refresh',
        expires: 1700000000000,
        accountId: 'acct_123',
      },
    });

    const copilotToken = providers['github-copilot'].decodeEnv({
      env: {
        OPENCODE_AUTH_CONTENT: JSON.stringify({
          'github-copilot': {
            type: 'oauth',
            access: '',
            refresh: 'gho_copilot_token',
            expires: 0,
            enterpriseUrl: 'corp.ghe.com',
          },
        }),
      },
    });
    expect(copilotToken).toEqual({
      accessToken: 'gho_copilot_token',
      metadata: { enterpriseUrl: 'corp.ghe.com' },
    });

    const opencodeGoApi = providers['opencode-go'].decodeEnv({
      env: {
        OPENCODE_AUTH_CONTENT: JSON.stringify({
          'opencode-go': {
            type: 'api',
            key: 'ocg_secret_key',
          },
        }),
      },
    });
    expect(opencodeGoApi).toEqual({
      accessToken: 'ocg_secret_key',
      metadata: { authType: 'api' },
    });
    expect(
      providers['opencode-go'].decodeEnv({
        env: {
          OPENCODE_AUTH_CONTENT: JSON.stringify({
            'opencode-go': {
              type: 'oauth',
              access: 'a',
              refresh: 'r',
              expires: 123,
            },
          }),
        },
      }),
    ).toBeUndefined();

    const gitlabWithEnvInstance = providers.gitlab.decodeEnv({
      env: {
        GITLAB_INSTANCE_URL: 'https://gitlab.internal.example',
        OPENCODE_AUTH_CONTENT: JSON.stringify({
          gitlab: {
            type: 'oauth',
            access: 'gl-access',
            refresh: 'gl-refresh',
            expires: 1800000000000,
          },
        }),
      },
    });
    expect(gitlabWithEnvInstance).toEqual({
      accessToken: 'gl-access',
      refreshToken: 'gl-refresh',
      expiresAt: 1800000000000,
      metadata: { enterpriseUrl: 'https://gitlab.internal.example' },
    });

    expect(
      providers.openai.decodeEnv({
        env: { OPENCODE_AUTH_CONTENT: '{not-valid-json' },
      }),
    ).toBeUndefined();
  });
});

describe('hostUserStore', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('resolves XDG_DATA_HOME, default ~/.local/share, and Windows ~/.opencode fallback', () => {
    expect(
      resolveOpenCodeAuthJsonPaths({
        env: { XDG_DATA_HOME: '/custom/xdg' },
        homeDirectory: '/home/alice',
        platform: 'linux',
      }),
    ).toEqual([join('/custom/xdg', 'opencode', 'auth.json')]);

    expect(
      resolveOpenCodeAuthJsonPaths({
        env: {},
        homeDirectory: '/home/alice',
        platform: 'darwin',
      }),
    ).toEqual([
      join('/home/alice', '.local', 'share', 'opencode', 'auth.json'),
    ]);

    expect(
      resolveOpenCodeAuthJsonPaths({
        env: {},
        homeDirectory: '/Users/alice',
        platform: 'win32',
      }),
    ).toEqual([
      join('/Users/alice', '.local', 'share', 'opencode', 'auth.json'),
      join('/Users/alice', '.opencode', 'auth.json'),
    ]);
  });

  test('reads and atomically writes auth.json with 0o600 permissions while preserving other providers', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'opencode-auth-test-'));
    tempDirs.push(tempDir);

    const authDir = join(tempDir, 'opencode');
    const authPath = join(authDir, 'auth.json');
    await mkdir(authDir, { recursive: true });
    await writeFile(
      authPath,
      JSON.stringify({
        openai: {
          type: 'oauth',
          access: 'old-access',
          refresh: 'old-refresh',
          expires: 1000,
          accountId: 'acct_keep',
        },
        xai: {
          type: 'oauth',
          access: 'xai-access',
          refresh: 'xai-refresh',
          expires: 2000,
        },
      }),
    );

    const openaiStore =
      OPENCODE_AUTHENTICATION_CONFIG.login!.providers.openai.hostUserStore!;
    const readToken = await openaiStore.read({
      env: { XDG_DATA_HOME: tempDir },
    });
    expect(readToken).toEqual({
      accessToken: 'old-access',
      refreshToken: 'old-refresh',
      expiresAt: 1000,
      metadata: { accountId: 'acct_keep' },
    });

    await openaiStore.write!({
      token: {
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        expiresAt: 9999,
        metadata: { accountId: 'acct_keep' },
      },
      env: { XDG_DATA_HOME: tempDir },
    });

    const written = JSON.parse(await readFile(authPath, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(written).toEqual({
      openai: {
        type: 'oauth',
        access: 'new-access',
        refresh: 'new-refresh',
        expires: 9999,
        accountId: 'acct_keep',
      },
      xai: {
        type: 'oauth',
        access: 'xai-access',
        refresh: 'xai-refresh',
        expires: 2000,
      },
    });

    if (process.platform !== 'win32') {
      const mode = statSync(authPath).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  test('reads from Windows ~/.opencode/auth.json fallback when primary store is absent', async () => {
    const tempHome = mkdtempSync(join(tmpdir(), 'opencode-auth-win-'));
    tempDirs.push(tempHome);

    const fallbackDir = join(tempHome, '.opencode');
    await mkdir(fallbackDir, { recursive: true });
    await writeFile(
      join(fallbackDir, 'auth.json'),
      JSON.stringify({
        gitlab: {
          type: 'oauth',
          access: 'win-gl-access',
          refresh: 'win-gl-refresh',
          expires: 5000,
          enterpriseUrl: 'https://gitlab.win.example',
        },
      }),
    );

    const store = createOpenCodeHostUserStore({
      providerId: 'gitlab',
      homeDirectory: tempHome,
      platform: 'win32',
    });
    const token = await store.read({ env: {} });
    expect(token).toEqual({
      accessToken: 'win-gl-access',
      refreshToken: 'win-gl-refresh',
      expiresAt: 5000,
      metadata: { enterpriseUrl: 'https://gitlab.win.example' },
    });
  });
});

describe('createOpenCodeModelRuntime and toOpenCodeModelId', () => {
  test('configures vercel provider with /v1 baseUrl for ai-gateway', () => {
    const runtime = createOpenCodeModelRuntime({
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'gw-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });
    expect(runtime.providerId).toBe('vercel');
    expect(runtime.apiKey).toBe('gw-key');
    expect(runtime.baseUrl).toBe('https://ai-gateway.vercel.sh/v1');

    expect(
      toOpenCodeModelId({
        modelId: 'anthropic/claude-sonnet-4.6',
        authentication: runtime.authentication,
      }),
    ).toBe('vercel/anthropic/claude-sonnet-4.6');
  });

  test('configures native provider and normalizes model IDs for direct and login modes', () => {
    const directRuntime = createOpenCodeModelRuntime({
      authentication: {
        mode: 'direct',
        provider: 'anthropic',
        apiKey: 'sk-ant-123',
        env: {
          ANTHROPIC_API_KEY: 'sk-ant-123',
          ANTHROPIC_BASE_URL: 'https://proxy.anthropic.example',
        },
      },
    });
    expect(directRuntime.providerId).toBe('anthropic');
    expect(directRuntime.apiKey).toBe('sk-ant-123');
    expect(directRuntime.baseUrl).toBe('https://proxy.anthropic.example');

    expect(
      toOpenCodeModelId({
        modelId: 'claude-sonnet-4.6',
        authentication: directRuntime.authentication,
      }),
    ).toBe('anthropic/claude-sonnet-4.6');
    expect(
      toOpenCodeModelId({
        modelId: 'anthropic/claude-sonnet-4.6',
        authentication: directRuntime.authentication,
      }),
    ).toBe('anthropic/claude-sonnet-4.6');
    expect(
      toOpenCodeModelId({
        modelId: 'vercel/anthropic/claude-sonnet-4.6',
        authentication: directRuntime.authentication,
      }),
    ).toBe('anthropic/claude-sonnet-4.6');
    expect(
      toOpenCodeModelId({
        modelId: undefined,
        authentication: directRuntime.authentication,
      }),
    ).toBe('anthropic/claude-sonnet-5-5');

    const loginRuntime = createOpenCodeModelRuntime({
      authentication: {
        mode: 'login',
        provider: 'openai',
        token: {
          accessToken: 'oa-tok',
          refreshToken: 'oa-ref',
          expiresAt: Date.now() + 60_000,
        },
      },
    });
    expect(loginRuntime.providerId).toBe('openai');
    expect(loginRuntime.apiKey).toBe('oa-tok');
    expect(loginRuntime.baseUrl).toBeUndefined();
    expect(
      toOpenCodeModelId({
        modelId: undefined,
        authentication: loginRuntime.authentication,
      }),
    ).toBe('openai/gpt-6.2-sol');
    expect(
      toOpenCodeModelId({
        modelId: 'gpt-5',
        authentication: loginRuntime.authentication,
      }),
    ).toBe('openai/gpt-5');
  });
});
