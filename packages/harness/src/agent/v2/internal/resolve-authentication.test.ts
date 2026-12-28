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

  it('adopts a fresher env login token over a stale store token and keeps store over stale or equal env', async () => {
    const { store, abortController } = await setupEngineStore();
    const onCredentialsRefresh = vi.fn();
    const staleTime = Date.now() + 600_000;
    const fresherTime = staleTime + 600_000;

    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'stale-store-access',
        refreshToken: 'R2',
        expiresAt: staleTime,
      },
    });

    // Fresher env token supersedes stale store token without firing onCredentialsRefresh
    const adopted = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'fresher-env-access',
            refreshToken: 'R3',
            expiresAt: fresherTime,
          }),
        },
        onCredentialsRefresh,
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(adopted.mode).toBe('login');
    if (adopted.mode === 'login') {
      expect(adopted.token.accessToken).toBe('fresher-env-access');
      expect(adopted.token.refreshToken).toBe('R3');
    }
    expect(store.get({ key: 'auth:login:claude' })).toEqual({
      accessToken: 'fresher-env-access',
      refreshToken: 'R3',
      expiresAt: fresherTime,
    });
    expect(onCredentialsRefresh).not.toHaveBeenCalled();

    // Older env token does NOT overwrite the newer store token
    const keptOlder = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'older-env-access',
            refreshToken: 'R1',
            expiresAt: staleTime,
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(keptOlder.mode).toBe('login');
    if (keptOlder.mode === 'login') {
      expect(keptOlder.token.accessToken).toBe('fresher-env-access');
    }

    // Equal-expiresAt env token does NOT overwrite the store token
    const keptEqual = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'equal-env-access',
            refreshToken: 'R3-alt',
            expiresAt: fresherTime,
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(keptEqual.mode).toBe('login');
    if (keptEqual.mode === 'login') {
      expect(keptEqual.token.accessToken).toBe('fresher-env-access');
    }
  });

  it('refreshes using an adopted fresher expiring-soon env token instead of a revoked cached store token', async () => {
    const { store, abortController } = await setupEngineStore();
    const onCredentialsRefresh = vi.fn();
    const requestedRefreshTokens: string[] = [];
    const mockFetch: typeof globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        refresh_token?: string;
      };
      requestedRefreshTokens.push(body.refresh_token ?? '');
      if (body.refresh_token !== 'R3') {
        return new Response('invalid_grant', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          access_token: 'rotated-from-R3',
          refresh_token: 'R4',
          expires_in: 3600,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'expired-store-access',
        refreshToken: 'R2-revoked',
        expiresAt: Date.now() - 600_000,
      },
    });

    const resolved = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'expiring-env-access',
            refreshToken: 'R3',
            expiresAt: Date.now() + 60_000,
          }),
        },
        onCredentialsRefresh,
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });

    expect(requestedRefreshTokens).toEqual(['R3']);
    expect(resolved.mode).toBe('login');
    if (resolved.mode === 'login') {
      expect(resolved.token.accessToken).toBe('rotated-from-R3');
      expect(resolved.token.refreshToken).toBe('R4');
    }
    expect(onCredentialsRefresh).toHaveBeenCalledTimes(1);
  });

  it('normalizes decoded env tokens and adopts a valid expiresAt when stored token lacks expiresAt', async () => {
    const { store, abortController } = await setupEngineStore();
    const specWithCustomDecode: HarnessV2Authentication = {
      login: {
        providers: {
          custom: {
            envVars: ['CUSTOM_OAUTH_JSON'],
            decodeEnv({ env }) {
              if (env.CUSTOM_OAUTH_JSON === 'nan') {
                return {
                  accessToken: 'nan-env-access',
                  expiresAt: Number.NaN,
                };
              }
              if (env.CUSTOM_OAUTH_JSON === 'valid') {
                return Object.assign(
                  {
                    accessToken: 'valid-env-access',
                    expiresAt: Date.now() + 600_000,
                  },
                  {
                    extraIgnoredField: () => 'not-serializable',
                  },
                );
              }
            },
          },
        },
      },
    };

    await store.set({
      key: 'auth:login:custom',
      value: {
        accessToken: 'stored-no-expiry',
      },
    });

    // Non-finite expiresAt is stripped by parseLoginToken and does not supersede store
    const withNaN = await resolveAuthentication({
      auth: { mode: 'login', env: { CUSTOM_OAUTH_JSON: 'nan' } },
      spec: specWithCustomDecode,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(withNaN.mode).toBe('login');
    if (withNaN.mode === 'login') {
      expect(withNaN.token.accessToken).toBe('stored-no-expiry');
    }

    // Valid expiresAt supersedes stored token with missing expiresAt and strips non-token fields
    const withValid = await resolveAuthentication({
      auth: { mode: 'login', env: { CUSTOM_OAUTH_JSON: 'valid' } },
      spec: specWithCustomDecode,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(withValid.mode).toBe('login');
    if (withValid.mode === 'login') {
      expect(withValid.token.accessToken).toBe('valid-env-access');
      expect(Object.keys(withValid.token).sort()).toEqual([
        'accessToken',
        'expiresAt',
      ]);
    }
  });

  it('adopts an env token when metadata.accountId changes even with an earlier expiresAt', async () => {
    const { store, abortController } = await setupEngineStore();
    const laterTime = Date.now() + 3_600_000;
    const earlierTime = Date.now() + 1_800_000;

    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'acct-1-access',
        refreshToken: 'R-acct-1',
        expiresAt: laterTime,
        metadata: { accountId: 'acct_1' },
      },
    });

    const resolved = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'acct-2-access',
            refreshToken: 'R-acct-2',
            expiresAt: earlierTime,
            metadata: { accountId: 'acct_2' },
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });

    expect(resolved.mode).toBe('login');
    if (resolved.mode === 'login') {
      expect(resolved.token.accessToken).toBe('acct-2-access');
      expect(resolved.token.metadata?.accountId).toBe('acct_2');
    }
    expect(store.get({ key: 'auth:login:claude' })).toMatchObject({
      accessToken: 'acct-2-access',
      refreshToken: 'R-acct-2',
      expiresAt: earlierTime,
    });
  });

  it('falls back to a different env token without expiresAt when stored token refresh fails, without overwriting healthy store', async () => {
    const { store, abortController } = await setupEngineStore();
    const mockFetch: typeof globalThis.fetch = vi.fn(
      async () => new Response('invalid_grant', { status: 400 }),
    );

    // 1. Healthy stored token is NOT overwritten by a no-expiresAt env token
    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'healthy-store-access',
        refreshToken: 'R2',
        expiresAt: Date.now() + 3_600_000,
      },
    });
    const healthy = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'opaque-env-access',
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });
    expect(healthy.mode).toBe('login');
    if (healthy.mode === 'login') {
      expect(healthy.token.accessToken).toBe('healthy-store-access');
    }
    expect(mockFetch).not.toHaveBeenCalled();

    // 2. When stored token is expiring soon and refresh fails, recover with the opaque env token
    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'revoked-store-access',
        refreshToken: 'R2-revoked',
        expiresAt: Date.now() - 10_000,
      },
    });
    const recovered = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'opaque-reauth-access',
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(recovered.mode).toBe('login');
    if (recovered.mode === 'login') {
      expect(recovered.token.accessToken).toBe('opaque-reauth-access');
      expect(recovered.refresh).toBeUndefined();
    }
    expect(store.get({ key: 'auth:login:claude' })).toEqual({
      accessToken: 'opaque-reauth-access',
    });
  });

  it('falls back to a clock-skewed env refresh token on stored refresh failure, but does not retry a much older stale env token', async () => {
    const { store, abortController } = await setupEngineStore();
    const requestedRefreshTokens: string[] = [];
    const mockFetch: typeof globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        refresh_token?: string;
      };
      requestedRefreshTokens.push(body.refresh_token ?? '');
      if (body.refresh_token === 'R3-skewed') {
        return new Response(
          JSON.stringify({
            access_token: 'recovered-access',
            refresh_token: 'R4',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('invalid_grant', { status: 400 });
    });

    const expiringTime = Date.now() + 30_000;
    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'store-access',
        refreshToken: 'R2-revoked',
        expiresAt: expiringTime,
      },
    });

    // Much older static env token (1 hour earlier) is NOT retried when store refresh fails
    await expect(
      resolveAuthentication({
        auth: {
          mode: 'login',
          env: {
            CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
              accessToken: 'old-static-access',
              refreshToken: 'R1-stale',
              expiresAt: expiringTime - 3_600_000,
            }),
          },
        },
        spec: sampleSpec,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
        fetch: mockFetch,
      }),
    ).rejects.toThrow('OAuth access token refresh failed with status 400.');
    expect(requestedRefreshTokens).toEqual(['R2-revoked']);

    // Slightly earlier expiresAt within clock/JWT-second skew recovers by refreshing R3-skewed
    requestedRefreshTokens.length = 0;
    const recovered = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'skewed-env-access',
            refreshToken: 'R3-skewed',
            expiresAt: expiringTime - 1_000,
          }),
        },
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });
    expect(requestedRefreshTokens).toEqual(['R2-revoked', 'R3-skewed']);
    expect(recovered.mode).toBe('login');
    if (recovered.mode === 'login') {
      expect(recovered.token.accessToken).toBe('recovered-access');
      expect(recovered.token.refreshToken).toBe('R4');
    }
  });

  it('adopts a different no-expiresAt env token when a non-refreshable stored token is already expired', async () => {
    const { store, abortController } = await setupEngineStore();
    const nonRefreshableSpec: HarnessV2Authentication = {
      login: {
        providers: {
          custom: {
            envVars: ['CUSTOM_OAUTH_JSON'],
            decodeEnv({ env }) {
              const raw = env.CUSTOM_OAUTH_JSON;
              return raw ? JSON.parse(raw) : undefined;
            },
          },
        },
      },
    };

    await store.set({
      key: 'auth:login:custom',
      value: {
        accessToken: 'expired-store-access',
        expiresAt: Date.now() - 10_000,
      },
    });

    const resolved = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CUSTOM_OAUTH_JSON: JSON.stringify({
            accessToken: 'fresh-opaque-access',
          }),
        },
      },
      spec: nonRefreshableSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(resolved.mode).toBe('login');
    if (resolved.mode === 'login') {
      expect(resolved.token.accessToken).toBe('fresh-opaque-access');
    }
  });

  it('adopts a fresher opt-in hostUserStore token over a stale cached store token when env is empty', async () => {
    const { store, abortController } = await setupEngineStore();
    const staleTime = Date.now() + 600_000;
    const fresherTime = staleTime + 600_000;
    const read = vi.fn(async () => ({
      accessToken: 'fresher-host-access',
      refreshToken: 'R3-host',
      expiresAt: fresherTime,
    }));
    const specWithHost: HarnessV2Authentication = {
      login: {
        providers: {
          claude: {
            envVars: ['CLAUDE_CODE_OAUTH_JSON'],
            decodeEnv({ env }) {
              const raw = env.CLAUDE_CODE_OAUTH_JSON;
              return raw ? JSON.parse(raw) : undefined;
            },
            hostUserStore: { read },
          },
        },
      },
    };

    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'stale-store-access',
        refreshToken: 'R2',
        expiresAt: staleTime,
      },
    });

    // Without readHostUserCredentials: true, hostUserStore is never read
    const withoutOptIn = await resolveAuthentication({
      auth: { mode: 'login', env: {} },
      spec: specWithHost,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(read).not.toHaveBeenCalled();
    expect(withoutOptIn.mode).toBe('login');
    if (withoutOptIn.mode === 'login') {
      expect(withoutOptIn.token.accessToken).toBe('stale-store-access');
    }

    // With readHostUserCredentials: true, fresher hostUserStore token is adopted
    const withOptIn = await resolveAuthentication({
      auth: { mode: 'login', env: {}, readHostUserCredentials: true },
      spec: specWithHost,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(withOptIn.mode).toBe('login');
    if (withOptIn.mode === 'login') {
      expect(withOptIn.token.accessToken).toBe('fresher-host-access');
    }
    expect(store.get({ key: 'auth:login:claude' })).toEqual({
      accessToken: 'fresher-host-access',
      refreshToken: 'R3-host',
      expiresAt: fresherTime,
    });
  });

  it('preserves cached store credentials when OAuth refresh fails transiently (HTTP 503)', async () => {
    const { store, abortController } = await setupEngineStore();
    const mockFetch: typeof globalThis.fetch = vi.fn(
      async () => new Response('service unavailable', { status: 503 }),
    );
    const expiringTime = Date.now() + 60_000;

    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'rotated-A1',
        refreshToken: 'R1',
        expiresAt: expiringTime,
      },
    });

    await expect(
      resolveAuthentication({
        auth: {
          mode: 'login',
          env: {
            CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
              accessToken: 'static-A0',
              refreshToken: 'R0',
            }),
          },
        },
        spec: sampleSpec,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
        fetch: mockFetch,
      }),
    ).rejects.toThrow('OAuth access token refresh failed with status 503.');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(store.get({ key: 'auth:login:claude' })).toEqual({
      accessToken: 'rotated-A1',
      refreshToken: 'R1',
      expiresAt: expiringTime,
    });
  });

  it('validates a no-expiresAt refreshable env token via OAuth before overwriting store on 400 rejection', async () => {
    const { store, abortController } = await setupEngineStore();
    const onCredentialsRefresh = vi.fn();
    const requestedRefreshTokens: string[] = [];
    const mockFetch: typeof globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        refresh_token?: string;
      };
      requestedRefreshTokens.push(body.refresh_token ?? '');
      if (body.refresh_token === 'R2-valid') {
        return new Response(
          JSON.stringify({
            access_token: 'validated-A3',
            refresh_token: 'R3',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('invalid_grant', { status: 400 });
    });

    const expiringTime = Date.now() - 10_000;
    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'store-A1',
        refreshToken: 'R1-revoked',
        expiresAt: expiringTime,
      },
    });

    // Stale static A0/R0 without expiresAt fails OAuth validation and does NOT overwrite store
    await expect(
      resolveAuthentication({
        auth: {
          mode: 'login',
          env: {
            CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
              accessToken: 'static-A0',
              refreshToken: 'R0-revoked',
            }),
          },
          onCredentialsRefresh,
        },
        spec: sampleSpec,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
        fetch: mockFetch,
      }),
    ).rejects.toThrow('OAuth access token refresh failed with status 400.');
    expect(requestedRefreshTokens).toEqual(['R1-revoked', 'R0-revoked']);
    expect(store.get({ key: 'auth:login:claude' })).toEqual({
      accessToken: 'store-A1',
      refreshToken: 'R1-revoked',
      expiresAt: expiringTime,
    });
    expect(onCredentialsRefresh).not.toHaveBeenCalled();

    // Fresh rotated A2/R2 without expiresAt passes OAuth validation and persists validated R3
    requestedRefreshTokens.length = 0;
    const recovered = await resolveAuthentication({
      auth: {
        mode: 'login',
        env: {
          CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
            accessToken: 'rotated-A2',
            refreshToken: 'R2-valid',
          }),
        },
        onCredentialsRefresh,
      },
      spec: sampleSpec,
      harnessId: 'test',
      sessionId: 'sess_1',
      store,
      abortSignal: abortController.signal,
      fetch: mockFetch,
    });
    expect(requestedRefreshTokens).toEqual(['R1-revoked', 'R2-valid']);
    expect(recovered.mode).toBe('login');
    if (recovered.mode === 'login') {
      expect(recovered.token.accessToken).toBe('validated-A3');
      expect(recovered.token.refreshToken).toBe('R3');
    }
    expect(onCredentialsRefresh).toHaveBeenCalledTimes(1);
  });

  it('preserves rotated credentials and propagates onCredentialsRefresh failures without triggering fallback', async () => {
    const { store, abortController } = await setupEngineStore();
    const mockFetch: typeof globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            access_token: 'rotated-A2',
            refresh_token: 'R2',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const onCredentialsRefresh = vi.fn(async () => {
      throw new Error('shared store unavailable');
    });

    await store.set({
      key: 'auth:login:claude',
      value: {
        accessToken: 'expiring-A1',
        refreshToken: 'R1',
        expiresAt: Date.now() - 10_000,
      },
    });

    await expect(
      resolveAuthentication({
        auth: {
          mode: 'login',
          env: {
            CLAUDE_CODE_OAUTH_JSON: JSON.stringify({
              accessToken: 'old-opaque-A0',
            }),
          },
          onCredentialsRefresh,
        },
        spec: sampleSpec,
        harnessId: 'test',
        sessionId: 'sess_1',
        store,
        abortSignal: abortController.signal,
        fetch: mockFetch,
      }),
    ).rejects.toThrow('shared store unavailable');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(onCredentialsRefresh).toHaveBeenCalledTimes(1);
    expect(store.get({ key: 'auth:login:claude' })).toMatchObject({
      accessToken: 'rotated-A2',
      refreshToken: 'R2',
    });
  });
});
