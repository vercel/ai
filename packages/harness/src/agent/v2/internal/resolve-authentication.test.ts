import { describe, expect, it, vi } from 'vitest';
import type { HarnessV2Authentication } from '../../../v2/harness-v2-authentication';
import { InMemoryWorld } from '../in-memory-world';
import { createLog } from './create-log';
import { createStorageEncryption } from './create-storage-encryption';
import { createStore } from './create-store';
import { resolveAuthentication } from './resolve-authentication';

async function setupEngineStore() {
  const world = new InMemoryWorld();
  const created = await world.events.create(null, {
    eventType: 'run_created',
    specVersion: world.specVersion,
    eventData: {
      deploymentId: 'dpl_test',
      workflowName: 'test',
      input: [],
    },
  });
  const runId = created.run.runId;
  const encryption = await createStorageEncryption({
    world,
    runId,
    deploymentId: 'dpl_test',
  });
  const log = createLog({ world, runId, encryption });
  const abortController = new AbortController();
  const store = createStore({
    log,
    namespace: 'engine',
    abortSignal: abortController.signal,
  });
  return { world, runId, encryption, log, store, abortController };
}

const sampleSpec: HarnessV2Authentication = {
  direct: {
    providers: {
      anthropic: {
        apiKeyEnvVars: ['ANTHROPIC_API_KEY'],
        extraEnvVars: ['ANTHROPIC_BASE_URL'],
      },
      openai: {
        apiKeyEnvVars: ['OPENAI_API_KEY'],
      },
    },
    defaultProvider: 'anthropic',
  },
  login: {
    providers: {
      claude: {
        envVars: ['CLAUDE_CODE_OAUTH_JSON'],
        decodeEnv({ env }) {
          const raw = env.CLAUDE_CODE_OAUTH_JSON;
          if (!raw) return;
          const parsed = JSON.parse(raw) as {
            accessToken: string;
            refreshToken?: string;
            expiresAt?: number;
          };
          return parsed;
        },
        encodeEnv({ token }) {
          return {
            CLAUDE_CODE_OAUTH_JSON: JSON.stringify(token),
          };
        },
        oauth: {
          tokenUrl: 'https://auth.example.com/oauth/token',
          clientId: 'client_123',
          requestFormat: 'json',
        },
      },
    },
    defaultProvider: 'claude',
  },
};

describe('resolveAuthentication', () => {
  it('enforces strict env isolation and never falls back to process.env when auth.env is provided', async () => {
    const { store, abortController } = await setupEngineStore();
    const prevKey = process.env.AI_GATEWAY_API_KEY;
    process.env.AI_GATEWAY_API_KEY = 'ambient-gw-key';
    try {
      await expect(
        resolveAuthentication({
          auth: { env: {} },
          spec: sampleSpec,
          harnessId: 'test',
          sessionId: 'sess_1',
          store,
          abortSignal: abortController.signal,
        }),
      ).rejects.toThrow("Harness 'test': no authentication credential found");
    } finally {
      if (prevKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
      else process.env.AI_GATEWAY_API_KEY = prevKey;
    }
  });

  it('resolves auto in fixed order ai-gateway -> direct -> login', async () => {
    const { store, abortController } = await setupEngineStore();

    const gw = await resolveAuthentication({
      auth: {
        env: {
          AI_GATEWAY_API_KEY: 'gw-key',
          ANTHROPIC_API_KEY: 'anth-key',
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({ accessToken: 'tok' }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(gw).toEqual({
      mode: 'ai-gateway',
      apiKey: 'gw-key',
      baseUrl: 'https://ai-gateway.vercel.sh',
    });

    const direct = await resolveAuthentication({
      auth: {
        env: {
          ANTHROPIC_API_KEY: 'anth-key',
          ANTHROPIC_BASE_URL: 'https://custom.anthropic.example',
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({ accessToken: 'tok' }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(direct).toEqual({
      mode: 'direct',
      provider: 'anthropic',
      apiKey: 'anth-key',
      env: {
        ANTHROPIC_API_KEY: 'anth-key',
        ANTHROPIC_BASE_URL: 'https://custom.anthropic.example',
      },
    });

    const login = await resolveAuthentication({
      auth: {
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'tok',
            expiresAt: Date.now() + 3_600_000,
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(login.mode).toBe('login');
    if (login.mode === 'login') {
      expect(login.provider).toBe('claude');
      expect(login.token.accessToken).toBe('tok');
    }
  });

  it('never reads hostUserStore unless readHostUserCredentials is true', async () => {
    const { store, abortController } = await setupEngineStore();
    const read = vi.fn(async () => ({
      accessToken: 'host-tok',
      expiresAt: Date.now() + 3_600_000,
    }));
    const specWithHost: HarnessV2Authentication = {
      login: {
        providers: {
          claude: {
            envVars: ['CLAUDE_CODE_OAUTH_JSON'],
            decodeEnv: () => undefined,
            hostUserStore: { read },
          },
        },
      },
    };

    await expect(
      resolveAuthentication({
        auth: { mode: 'login', env: {} },
        spec: specWithHost,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow('no login credential found');
    expect(read).not.toHaveBeenCalled();

    const optedIn = await resolveAuthentication({
      auth: { mode: 'login', env: {}, readHostUserCredentials: true },
      spec: specWithHost,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(optedIn.mode).toBe('login');
    if (optedIn.mode === 'login') {
      expect(optedIn.token.accessToken).toBe('host-tok');
    }
  });

  it('never reads direct hostUserStore unless readHostUserCredentials is true', async () => {
    const { store, abortController } = await setupEngineStore();
    const read = vi.fn(async () => 'sk-from-host-helper');
    const specWithDirectHost: HarnessV2Authentication = {
      direct: {
        providers: {
          anthropic: {
            apiKeyEnvVars: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
            extraEnvVars: ['ANTHROPIC_BASE_URL'],
            hostUserStore: { read },
          },
        },
        defaultProvider: 'anthropic',
      },
    };

    await expect(
      resolveAuthentication({
        auth: { mode: 'direct', env: {} },
        spec: specWithDirectHost,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow('no direct API key found');
    expect(read).not.toHaveBeenCalled();

    const optedIn = await resolveAuthentication({
      auth: {
        mode: 'direct',
        env: { ANTHROPIC_BASE_URL: 'https://proxy.example.com' },
        readHostUserCredentials: true,
      },
      spec: specWithDirectHost,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(optedIn).toEqual({
      mode: 'direct',
      provider: 'anthropic',
      apiKey: 'sk-from-host-helper',
      env: {
        ANTHROPIC_API_KEY: 'sk-from-host-helper',
        ANTHROPIC_BASE_URL: 'https://proxy.example.com',
      },
    });
  });

  it('prefers explicit env vars over direct hostUserStore even when readHostUserCredentials is true', async () => {
    const { store, abortController } = await setupEngineStore();
    const read = vi.fn(async () => 'sk-from-host-helper');
    const specWithDirectHost: HarnessV2Authentication = {
      direct: {
        providers: {
          anthropic: {
            apiKeyEnvVars: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
            hostUserStore: { read },
          },
          openai: {
            apiKeyEnvVars: ['OPENAI_API_KEY'],
          },
        },
        defaultProvider: 'anthropic',
      },
    };

    const withAnthropicEnv = await resolveAuthentication({
      auth: {
        mode: 'auto',
        env: { ANTHROPIC_API_KEY: 'sk-explicit-env' },
        readHostUserCredentials: true,
      },
      spec: specWithDirectHost,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(withAnthropicEnv).toEqual({
      mode: 'direct',
      provider: 'anthropic',
      apiKey: 'sk-explicit-env',
      env: { ANTHROPIC_API_KEY: 'sk-explicit-env' },
    });
    expect(read).not.toHaveBeenCalled();

    const withOtherProviderEnv = await resolveAuthentication({
      auth: {
        mode: 'auto',
        env: { OPENAI_API_KEY: 'sk-openai-env' },
        readHostUserCredentials: true,
      },
      spec: specWithDirectHost,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(withOtherProviderEnv).toEqual({
      mode: 'direct',
      provider: 'openai',
      apiKey: 'sk-openai-env',
      env: { OPENAI_API_KEY: 'sk-openai-env' },
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('falls through from direct hostUserStore to login in auto mode when direct store returns undefined', async () => {
    const { store, abortController } = await setupEngineStore();
    const directRead = vi.fn(async () => undefined);
    const loginRead = vi.fn(async () => ({
      accessToken: 'host-login-tok',
      expiresAt: Date.now() + 3_600_000,
    }));
    const spec: HarnessV2Authentication = {
      direct: {
        providers: {
          anthropic: {
            apiKeyEnvVars: ['ANTHROPIC_API_KEY'],
            hostUserStore: { read: directRead },
          },
        },
        defaultProvider: 'anthropic',
      },
      login: {
        providers: {
          claude: {
            envVars: ['CLAUDE_CODE_OAUTH_JSON'],
            decodeEnv: () => undefined,
            hostUserStore: { read: loginRead },
          },
        },
        defaultProvider: 'claude',
      },
    };

    const resolved = await resolveAuthentication({
      auth: { mode: 'auto', env: {}, readHostUserCredentials: true },
      spec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(directRead).toHaveBeenCalledTimes(1);
    expect(loginRead).toHaveBeenCalledTimes(1);
    expect(resolved.mode).toBe('login');
    if (resolved.mode === 'login') {
      expect(resolved.token.accessToken).toBe('host-login-tok');
    }
  });

  it('refreshes expiring OAuth tokens, persists to store, reuses on later drives, and calls onCredentialsRefresh', async () => {
    const { store, abortController } = await setupEngineStore();
    const onCredentialsRefresh = vi.fn();
    const mockFetch: typeof globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: 'rotated-access',
            refresh_token: 'rotated-refresh',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );

    const initialEnv = {
      CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
        accessToken: 'expired-access',
        refreshToken: 'initial-refresh',
        expiresAt: Date.now() - 10_000,
      }),
    };

    const first = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: initialEnv,
        onCredentialsRefresh,
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(first.mode).toBe('login');
    if (first.mode === 'login') {
      expect(first.token.accessToken).toBe('rotated-access');
      expect(first.token.refreshToken).toBe('rotated-refresh');
    }
    expect(onCredentialsRefresh).toHaveBeenCalledTimes(1);
    expect(onCredentialsRefresh.mock.calls[0]?.[0].sessionId).toBe('sess_1');

    const second = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: initialEnv,
        onCredentialsRefresh,
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(second.mode).toBe('login');
    if (second.mode === 'login') {
      expect(second.token.accessToken).toBe('rotated-access');
    }
  });

  it('supports per-session async auth resolver', async () => {
    const { store, abortController } = await setupEngineStore();
    const resolved = await resolveAuthentication({
      auth: async ({ sessionId }) => ({
        mode: 'direct',
        provider: 'openai',
        env: { OPENAI_API_KEY: `key-for-${sessionId}` },
      }),
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'tenant-42',
      store,
      abortSignal: abortController.signal,
    });

    expect(resolved).toEqual({
      mode: 'direct',
      provider: 'openai',
      apiKey: 'key-for-tenant-42',
      env: { OPENAI_API_KEY: 'key-for-tenant-42' },
    });
  });

  it('rejects unsafe dynamic OAuth tokenUrl values before calling fetch', async () => {
    const { store, abortController } = await setupEngineStore();
    const mockFetch = vi.fn<typeof globalThis.fetch>();

    for (const unsafeTokenUrl of [
      'http://auth.example.com/oauth/token',
      'https://127.0.0.1/oauth/token',
      'https://169.254.169.254/latest/meta-data',
      'https://gitlab.internal/oauth/token',
    ]) {
      const specWithDynamicTokenUrl: HarnessV2Authentication = {
        login: {
          providers: {
            custom: {
              envVars: ['CUSTOM_OAUTH_JSON'],
              decodeEnv({ env }) {
                const raw = env.CUSTOM_OAUTH_JSON;
                if (!raw) return;
                return JSON.parse(raw);
              },
              oauth: {
                tokenUrl: ({ token }) =>
                  token.metadata?.tokenUrl ?? 'https://auth.example.com/token',
                clientId: 'client_123',
              },
            },
          },
        },
      };

      await expect(
        resolveAuthentication({
          auth: {
            mode: 'login',
            env: {
              CUSTOM_OAUTH_JSON: JSON.stringify({
                accessToken: 'expired-access',
                refreshToken: 'refresh-tok',
                expiresAt: Date.now() - 10_000,
                metadata: { tokenUrl: unsafeTokenUrl },
              }),
            },
          },
          spec: specWithDynamicTokenUrl,
          harnessId: 'test',
          sessionId: 'sess_1',
          store,
          abortSignal: abortController.signal,
          fetch: mockFetch,
        }),
      ).rejects.toThrow();
    }

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('validates discovery fetches made inside dynamic tokenUrl resolvers', async () => {
    const { store, abortController } = await setupEngineStore();
    const mockFetch = vi.fn<typeof globalThis.fetch>();

    const specWithDiscovery: HarnessV2Authentication = {
      login: {
        providers: {
          custom: {
            envVars: ['CUSTOM_OAUTH_JSON'],
            decodeEnv({ env }) {
              const raw = env.CUSTOM_OAUTH_JSON;
              if (!raw) return;
              return JSON.parse(raw);
            },
            oauth: {
              async tokenUrl({ token, fetch }) {
                const issuer =
                  token.metadata?.issuer ?? 'https://auth.example.com';
                const response = await fetch(
                  `${issuer}/.well-known/openid-configuration`,
                );
                const data = (await response.json()) as {
                  token_endpoint: string;
                };
                return data.token_endpoint;
              },
              clientId: 'client_123',
            },
          },
        },
      },
    };

    await expect(
      resolveAuthentication({
        auth: {
          mode: 'login',
          env: {
            CUSTOM_OAUTH_JSON: JSON.stringify({
              accessToken: 'expired-access',
              refreshToken: 'refresh-tok',
              expiresAt: Date.now() - 10_000,
              metadata: { issuer: 'https://169.254.169.254' },
            }),
          },
        },
        spec: specWithDiscovery,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
        fetch: mockFetch,
      }),
    ).rejects.toThrow('OAuth discovery URL is not allowed.');

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects unknown auth mode strings and unknown auth config keys (such as V1 env records)', async () => {
    const { store, abortController } = await setupEngineStore();

    await expect(
      resolveAuthentication({
        auth: 'anthropic' as never,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow("invalid `auth` mode 'anthropic'");

    await expect(
      resolveAuthentication({
        auth: { mode: 'custom' } as never,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow("invalid `auth.mode` value 'custom'");

    await expect(
      resolveAuthentication({
        auth: { ANTHROPIC_API_KEY: 'sk-ant-tenant' } as never,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
      }),
    ).rejects.toThrow("unknown `auth` configuration key 'ANTHROPIC_API_KEY'");
  });

  it('adopts a fresher env login token over a stale cached store token without letting stale env overwrite newer store', async () => {
    const { store, abortController } = await setupEngineStore();
    const spec: HarnessV2Authentication = {
      login: {
        providers: {
          custom: {
            envVars: ['CUSTOM_OAUTH_JSON'],
            decodeEnv({ env }) {
              const raw = env.CUSTOM_OAUTH_JSON;
              if (!raw) return;
              return JSON.parse(raw);
            },
            encodeEnv({ token }) {
              return { CUSTOM_OAUTH_JSON: JSON.stringify(token) };
            },
          },
        },
      },
    };

    const staleTime = Date.now() + 300_000;
    const fresherTime = staleTime + 600_000;

    await store.set({
      key: 'auth:login:custom',
      value: {
        accessToken: 'stale-store-access',
        refreshToken: 'R2',
        expiresAt: staleTime,
      },
    });

    // Fresher env token supersedes stale store token
    const adopted = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CUSTOM_OAUTH_JSON: JSON.stringify({
            accessToken: 'fresher-env-access',
            refreshToken: 'R3',
            expiresAt: fresherTime,
          }),
        },
      },
      spec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(adopted.mode).toBe('login');
    if (adopted.mode === 'login') {
      expect(adopted.token.accessToken).toBe('fresher-env-access');
    }

    // Stale env token does NOT overwrite the newer store token
    const kept = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CUSTOM_OAUTH_JSON: JSON.stringify({
            accessToken: 'stale-env-access',
            refreshToken: 'R1',
            expiresAt: staleTime,
          }),
        },
      },
      spec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(kept.mode).toBe('login');
    if (kept.mode === 'login') {
      expect(kept.token.accessToken).toBe('fresher-env-access');
    }
  });
});
