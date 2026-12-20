import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Log,
  type HarnessV2LogAdapterEvent,
  type HarnessV2ResolvedAuthentication,
} from '@ai-sdk/harness';
import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  CHATGPT_CODEX_BASE_URL,
  CODEX_AUTH_JSON_ENV_VAR,
  CODEX_AUTHENTICATION,
  CODEX_KEYRING_SERVICE,
  CODEX_OAUTH_CLIENT_ID,
  CODEX_OAUTH_TOKEN_URL,
  createCodexHostUserStore,
  prepareCodexSandboxAuth,
  type CodexKeyring,
} from './codex-auth';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'codex-auth-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeJwt(options: { payload: Record<string, unknown> }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString(
    'base64url',
  );
  const body = Buffer.from(JSON.stringify(options.payload)).toString(
    'base64url',
  );
  return `${header}.${body}.sig`;
}

function createMemoryKeyring(): {
  keyring: CodexKeyring;
  entries: Map<string, string>;
} {
  const entries = new Map<string, string>();
  return {
    entries,
    keyring: {
      async read({ service, account }) {
        return entries.get(`${service}::${account}`);
      },
      async write({ service, account, value }) {
        entries.set(`${service}::${account}`, value);
      },
    },
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

/**
 * In-memory log that keeps the adapter events it receives.
 */
function createLog(): Pick<HarnessV2Log, 'append' | 'getAdapterEvents'> {
  const events: HarnessV2LogAdapterEvent[] = [];
  return {
    append: vi.fn(async (event: HarnessV2LogAdapterEvent) => {
      if (events.some(existing => existing.id === event.id)) return false;
      events.push(event);
      return true;
    }),
    getAdapterEvents: query =>
      events.filter(event => query?.type == null || event.type === query.type),
  };
}

/**
 * Prepares the credentials of a drive with a sandbox that records its
 * request transformations.
 */
async function prepare(options: {
  authentication: HarnessV2ResolvedAuthentication;
  log?: ReturnType<typeof createLog>;
  headers?: Readonly<Record<string, string>>;
}) {
  const addRequestTransformations = vi.fn(async () => {});
  const provider = await prepareCodexSandboxAuth({
    sandboxSession: { addRequestTransformations } as never,
    log: options.log ?? createLog(),
    authentication: options.authentication,
    headers: options.headers,
  });
  const placeholder = provider.environment.CODEX_API_KEY;
  return {
    provider: {
      ...provider,
      environment: { CODEX_API_KEY: placeholder?.replace(/_.+$/, '_<random>') },
    },
    placeholder,
    transformations: JSON.parse(
      JSON.stringify(addRequestTransformations.mock.calls).replaceAll(
        placeholder ?? '',
        '<placeholder>',
      ),
    ),
  };
}

describe('CODEX_AUTHENTICATION', () => {
  test('declares direct openai provider and login codex provider', () => {
    expect(CODEX_AUTHENTICATION.direct).toEqual({
      providers: {
        openai: {
          apiKeyEnvVars: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
          extraEnvVars: ['OPENAI_BASE_URL'],
        },
      },
      defaultProvider: 'openai',
    });
    expect(CODEX_AUTHENTICATION.login?.defaultProvider).toBe('codex');
    const codexLogin = CODEX_AUTHENTICATION.login?.providers.codex;
    expect(codexLogin?.envVars).toEqual([CODEX_AUTH_JSON_ENV_VAR]);
    expect(codexLogin?.oauth).toEqual({
      tokenUrl: CODEX_OAUTH_TOKEN_URL,
      clientId: CODEX_OAUTH_CLIENT_ID,
      requestFormat: 'json',
    });
    expect(codexLogin?.hostUserStore).toBeDefined();
  });

  test('decodes and encodes CODEX_AUTH_JSON in native and normalized formats', () => {
    const codexLogin = CODEX_AUTHENTICATION.login!.providers.codex;
    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });

    const decodedNative = codexLogin.decodeEnv({
      env: {
        [CODEX_AUTH_JSON_ENV_VAR]: JSON.stringify({
          auth_mode: 'chatgpt',
          tokens: {
            access_token: jwt,
            refresh_token: 'native_refresh',
            account_id: 'acct_native',
          },
        }),
      },
    });
    expect(decodedNative).toEqual({
      accessToken: jwt,
      refreshToken: 'native_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_native' },
    });

    const encoded = codexLogin.encodeEnv!({ token: decodedNative! });
    expect(Object.keys(encoded)).toEqual([CODEX_AUTH_JSON_ENV_VAR]);
    expect(JSON.parse(encoded[CODEX_AUTH_JSON_ENV_VAR])).toEqual({
      auth_mode: 'chatgpt',
      tokens: {
        access_token: jwt,
        refresh_token: 'native_refresh',
        account_id: 'acct_native',
      },
    });

    const decodedNormalized = codexLogin.decodeEnv({
      env: {
        [CODEX_AUTH_JSON_ENV_VAR]: JSON.stringify({
          accessToken: jwt,
          refreshToken: 'norm_refresh',
          metadata: { accountId: 'acct_norm' },
        }),
      },
    });
    expect(decodedNormalized).toEqual({
      accessToken: jwt,
      refreshToken: 'norm_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_norm' },
    });

    expect(
      codexLogin.decodeEnv({
        env: { [CODEX_AUTH_JSON_ENV_VAR]: 'not-json' },
      }),
    ).toBeUndefined();
    expect(
      codexLogin.decodeEnv({
        env: {
          [CODEX_AUTH_JSON_ENV_VAR]: JSON.stringify({
            auth_mode: 'api_key',
            tokens: { access_token: jwt },
          }),
        },
      }),
    ).toBeUndefined();

    const decodedWithoutAuthMode = codexLogin.decodeEnv({
      env: {
        [CODEX_AUTH_JSON_ENV_VAR]: JSON.stringify({
          OPENAI_API_KEY: null,
          tokens: {
            access_token: jwt,
            refresh_token: 'legacy_refresh',
            account_id: 'acct_legacy',
          },
        }),
      },
    });
    expect(decodedWithoutAuthMode).toEqual({
      accessToken: jwt,
      refreshToken: 'legacy_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_legacy' },
    });

    expect(
      codexLogin.decodeEnv({
        env: {
          [CODEX_AUTH_JSON_ENV_VAR]: JSON.stringify({
            OPENAI_API_KEY: 'sk-test',
            tokens: { access_token: jwt },
          }),
        },
      }),
    ).toBeUndefined();
  });
});

describe('createCodexHostUserStore', () => {
  test('reads and atomically writes CODEX_HOME/auth.json with 0o600 while preserving siblings', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    await writeFile(
      join(codexHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        extra_field: 'keep-me',
        tokens: {
          access_token: jwt,
          refresh_token: 'file_refresh',
          account_id: 'acct_file',
          id_token: 'keep-id-token',
        },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'darwin',
      keyring: createMemoryKeyring().keyring,
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token).toEqual({
      accessToken: jwt,
      refreshToken: 'file_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_file' },
    });

    await store.write!({
      token: {
        accessToken: 'rotated_access',
        refreshToken: 'rotated_refresh',
        metadata: { accountId: 'acct_file' },
      },
      env: { CODEX_HOME: codexHome },
    });

    const authPath = join(codexHome, 'auth.json');
    const fileStat = await stat(authPath);
    expect(fileStat.mode & 0o777).toBe(0o600);

    const updated = JSON.parse(await readFile(authPath, 'utf8'));
    expect(updated.auth_mode).toBe('chatgpt');
    expect(updated.extra_field).toBe('keep-me');
    expect(updated.tokens).toEqual({
      access_token: 'rotated_access',
      refresh_token: 'rotated_refresh',
      account_id: 'acct_file',
      id_token: 'keep-id-token',
    });
    expect(updated.last_refresh).toEqual(expect.any(String));
  });

  test('defaults to ~/.codex when CODEX_HOME is unset', async () => {
    const home = await makeTempDir();
    const defaultCodexHome = join(home, '.codex');
    await mkdir(defaultCodexHome, { recursive: true });
    const jwt = makeJwt({ payload: { exp: 1_850_000_000 } });
    await writeFile(
      join(defaultCodexHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: jwt, refresh_token: 'default_refresh' },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'linux',
      keyring: createMemoryKeyring().keyring,
    });

    const token = await store.read({ env: {} });
    expect(token?.accessToken).toBe(jwt);
    expect(token?.refreshToken).toBe('default_refresh');
  });

  test('reads and writes keyring when cli_auth_credentials_store is keyring', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "keyring" # comment\n',
    );
    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const canonicalHome = await realpath(codexHome);
    const account = `cli|${createHash('sha256').update(canonicalHome).digest('hex').slice(0, 16)}`;

    const { keyring, entries } = createMemoryKeyring();
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${account}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: {
          access_token: jwt,
          refresh_token: 'kr_refresh',
          account_id: 'acct_kr',
        },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'darwin',
      keyring,
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token?.accessToken).toBe(jwt);
    expect(token?.metadata?.accountId).toBe('acct_kr');

    await store.write!({
      token: {
        accessToken: 'kr_rotated',
        refreshToken: 'kr_refresh_2',
        metadata: { accountId: 'acct_kr' },
      },
      env: { CODEX_HOME: codexHome },
    });

    const updated = JSON.parse(
      entries.get(`${CODEX_KEYRING_SERVICE}::${account}`)!,
    );
    expect(updated.tokens.access_token).toBe('kr_rotated');
    expect(updated.tokens.refresh_token).toBe('kr_refresh_2');
  });

  test('prefers keyring over auth.json in auto mode and falls back to file when keyring is empty', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      "cli_auth_credentials_store = 'auto'\n",
    );
    const fileJwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const keyringJwt = makeJwt({ payload: { exp: 1_900_000_000 } });
    await writeFile(
      join(codexHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: fileJwt, account_id: 'acct_file' },
      }),
    );

    const { keyring, entries } = createMemoryKeyring();
    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'darwin',
      keyring,
    });

    const fallback = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(fallback?.metadata?.accountId).toBe('acct_file');

    const canonicalHome = await realpath(codexHome);
    const account = `cli|${createHash('sha256').update(canonicalHome).digest('hex').slice(0, 16)}`;
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${account}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: keyringJwt, account_id: 'acct_kr' },
      }),
    );

    const fromKeyring = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(fromKeyring?.metadata?.accountId).toBe('acct_kr');
  });

  test('returns undefined and does not write in ephemeral mode', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "ephemeral"\n',
    );
    await writeFile(
      join(codexHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: 'ignored' },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'darwin',
      keyring: createMemoryKeyring().keyring,
    });

    expect(
      await store.read({ env: { CODEX_HOME: codexHome } }),
    ).toBeUndefined();

    await store.write!({
      token: { accessToken: 'should-not-write' },
      env: { CODEX_HOME: codexHome },
    });
    const unchanged = JSON.parse(
      await readFile(join(codexHome, 'auth.json'), 'utf8'),
    );
    expect(unchanged.tokens.access_token).toBe('ignored');
  });

  test('ignores cli_auth_credentials_store nested inside a TOML section', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      '[other]\ncli_auth_credentials_store = "ephemeral"\n',
    );
    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    await writeFile(
      join(codexHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: jwt },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'darwin',
      keyring: createMemoryKeyring().keyring,
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token?.accessToken).toBe(jwt);
  });

  test('uses Windows extended-length drive path prefix (\\\\?\\) for keyring lookups', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "keyring"\n',
    );

    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const winDrivePath = 'C:\\Users\\me\\.codex';
    const expectedAccount = `cli|${createHash('sha256')
      .update(`\\\\?\\${winDrivePath}`)
      .digest('hex')
      .slice(0, 16)}`;

    const { keyring, entries } = createMemoryKeyring();
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${expectedAccount}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: {
          access_token: jwt,
          refresh_token: 'win_drive_refresh',
          account_id: 'acct_win_drive',
        },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'win32',
      keyring,
      resolveRealpath: async () => winDrivePath,
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token?.accessToken).toBe(jwt);
    expect(token?.metadata?.accountId).toBe('acct_win_drive');

    await store.write!({
      token: {
        accessToken: 'win_drive_rotated',
        refreshToken: 'win_drive_refresh_2',
        metadata: { accountId: 'acct_win_drive' },
      },
      env: { CODEX_HOME: codexHome },
    });
    const updated = JSON.parse(
      entries.get(`${CODEX_KEYRING_SERVICE}::${expectedAccount}`)!,
    );
    expect(updated.tokens.access_token).toBe('win_drive_rotated');
  });

  test('uses Windows extended-length UNC path prefix (\\\\?\\UNC\\) for keyring lookups', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "keyring"\n',
    );

    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const winUncPath = '\\\\server\\share\\.codex';
    const expectedAccount = `cli|${createHash('sha256')
      .update('\\\\?\\UNC\\server\\share\\.codex')
      .digest('hex')
      .slice(0, 16)}`;

    const { keyring, entries } = createMemoryKeyring();
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${expectedAccount}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: {
          access_token: jwt,
          refresh_token: 'win_unc_refresh',
          account_id: 'acct_win_unc',
        },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'win32',
      keyring,
      resolveRealpath: async () => winUncPath,
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token?.accessToken).toBe(jwt);
    expect(token?.metadata?.accountId).toBe('acct_win_unc');
  });

  test('hashes unresolved CODEX_HOME without prefix on Windows when realpath fails', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "keyring"\n',
    );

    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const expectedAccount = `cli|${createHash('sha256')
      .update(codexHome)
      .digest('hex')
      .slice(0, 16)}`;

    const { keyring, entries } = createMemoryKeyring();
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${expectedAccount}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: {
          access_token: jwt,
          account_id: 'acct_fallback',
        },
      }),
    );

    const store = createCodexHostUserStore({
      homeDirectory: home,
      platform: 'win32',
      keyring,
      resolveRealpath: async () => {
        throw new Error('ENOENT');
      },
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token?.accessToken).toBe(jwt);
    expect(token?.metadata?.accountId).toBe('acct_fallback');
  });
});

describe('prepareCodexSandboxAuth', () => {
  test('sends a placeholder to the OpenAI API and swaps in the API key', async () => {
    const { provider, transformations } = await prepare({
      authentication: {
        mode: 'direct',
        provider: 'openai',
        apiKey: 'sk-test',
        env: { OPENAI_API_KEY: 'sk-test' },
      },
    });

    expect({ provider, transformations }).toMatchInlineSnapshot(`
      {
        "provider": {
          "baseUrl": "https://api.openai.com/v1",
          "environment": {
            "CODEX_API_KEY": "aisdkhc_<random>",
          },
          "gateway": false,
        },
        "transformations": [
          [
            [
              {
                "match": {
                  "headers": [
                    {
                      "key": {
                        "exact": "Authorization",
                      },
                      "value": {
                        "exact": "Bearer <placeholder>",
                      },
                    },
                  ],
                  "host": "api.openai.com",
                  "path": {
                    "startsWith": "/v1",
                  },
                },
                "transform": {
                  "headers": {
                    "Authorization": "Bearer sk-test",
                  },
                },
              },
            ],
          ],
        ],
      }
    `);
  });

  test('uses a custom OpenAI base URL', async () => {
    const { provider, transformations } = await prepare({
      authentication: {
        mode: 'direct',
        provider: 'openai',
        apiKey: 'sk-test',
        env: {
          OPENAI_API_KEY: 'sk-test',
          OPENAI_BASE_URL: 'https://proxy.test/v1/',
        },
      },
    });

    expect({
      baseUrl: provider.baseUrl,
      match: transformations[0][0][0].match,
    }).toMatchInlineSnapshot(`
      {
        "baseUrl": "https://proxy.test/v1",
        "match": {
          "headers": [
            {
              "key": {
                "exact": "Authorization",
              },
              "value": {
                "exact": "Bearer <placeholder>",
              },
            },
          ],
          "host": "proxy.test",
          "path": {
            "startsWith": "/v1",
          },
        },
      }
    `);
  });

  test.each([
    {
      baseUrl: 'https://ai-gateway.vercel.sh',
      host: 'ai-gateway.vercel.sh',
      path: '/v1',
      credentials: { oidcToken: 'oidc-token' },
      expectedToken: 'oidc-token',
    },
    {
      baseUrl: 'https://proxy.test/gateway/',
      host: 'proxy.test',
      path: '/gateway/v1',
      credentials: { apiKey: 'gateway-key' },
      expectedToken: 'gateway-key',
    },
  ])(
    'only brokers Codex model requests at $baseUrl',
    async ({ baseUrl, host, path, credentials, expectedToken }) => {
      const { provider, transformations } = await prepare({
        authentication: { mode: 'ai-gateway', baseUrl, ...credentials },
      });

      expect(provider).toEqual({
        baseUrl: `https://${host}${path}`,
        environment: { CODEX_API_KEY: 'aisdkhc_<random>' },
        gateway: true,
      });
      const headers = [
        {
          key: { exact: 'Authorization' },
          value: { exact: 'Bearer <placeholder>' },
        },
      ];
      const transform = {
        headers: { Authorization: `Bearer ${expectedToken}` },
      };
      expect(transformations).toEqual([
        [
          [
            {
              match: {
                host,
                headers,
                method: ['POST'],
                path: { exact: `${path}/responses` },
              },
              transform,
            },
            {
              match: {
                host,
                headers,
                method: ['GET'],
                path: { exact: `${path}/models` },
              },
              transform,
            },
          ],
        ],
      ]);
    },
  );

  test('routes login auth through ChatGPT Codex backend and injects ChatGPT-Account-ID header', async () => {
    const { provider, transformations } = await prepare({
      authentication: {
        mode: 'login',
        provider: 'codex',
        token: {
          accessToken: 'chatgpt-access-token',
          refreshToken: 'chatgpt-refresh-token',
          metadata: { accountId: 'acct_123' },
        },
      },
      headers: { 'x-custom': 'value' },
    });

    expect(provider.baseUrl).toBe(CHATGPT_CODEX_BASE_URL);
    expect(provider.gateway).toBe(false);
    expect(transformations).toEqual([
      [
        [
          {
            match: {
              host: 'chatgpt.com',
              path: { startsWith: '/backend-api/codex' },
              headers: [
                {
                  key: { exact: 'Authorization' },
                  value: { exact: 'Bearer <placeholder>' },
                },
              ],
            },
            transform: {
              headers: {
                'x-custom': 'value',
                'ChatGPT-Account-ID': 'acct_123',
                Authorization: 'Bearer chatgpt-access-token',
              },
            },
          },
        ],
      ],
    ]);
  });

  test('omits ChatGPT-Account-ID header when login token has no accountId', async () => {
    const { provider, transformations } = await prepare({
      authentication: {
        mode: 'login',
        provider: 'codex',
        token: {
          accessToken: 'chatgpt-access-token',
        },
      },
    });

    expect(provider.baseUrl).toBe(CHATGPT_CODEX_BASE_URL);
    expect(transformations[0][0][0].transform.headers).toEqual({
      Authorization: 'Bearer chatgpt-access-token',
    });
  });

  test('reuses the placeholder of the session across drives', async () => {
    const log = createLog();
    const authentication: HarnessV2ResolvedAuthentication = {
      mode: 'direct',
      provider: 'openai',
      apiKey: 'sk-test',
      env: {},
    };

    const first = await prepare({ authentication, log });
    const second = await prepare({ authentication, log });

    expect(second.placeholder).toBe(first.placeholder);
    expect(first.placeholder).toMatch(/^aisdkhc_[A-Za-z0-9_-]{43}$/);
  });

  test('refuses a sandbox without request transformations', async () => {
    await expect(
      prepareCodexSandboxAuth({
        sandboxSession: {} as never,
        log: createLog(),
        authentication: {
          mode: 'direct',
          provider: 'openai',
          apiKey: 'sk-test',
          env: {},
        },
      }),
    ).rejects.toBeInstanceOf(HarnessCapabilityUnsupportedError);
  });
});
