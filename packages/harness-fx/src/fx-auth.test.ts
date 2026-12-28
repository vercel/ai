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
  CODEX_KEYRING_SERVICE,
  CODEX_OAUTH_CLIENT_ID,
  CODEX_OAUTH_TOKEN_URL,
  DEFAULT_GROK_ISSUER,
  DEFAULT_VERCEL_OAUTH_CLIENT_ID,
  FX_AUTHENTICATION,
  GROK_OAUTH_CLIENT_ID,
  VERCEL_KEYCHAIN_SERVICE,
  VERCEL_OAUTH_TOKEN_URL,
  createFxHostUserStore,
  type FxKeyring,
} from './fx-auth';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'fx-auth-test-'));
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
  keyring: FxKeyring;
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

describe('FX_AUTHENTICATION', () => {
  test('declares direct ai-gateway provider and login providers with defaults', () => {
    expect(FX_AUTHENTICATION.direct).toEqual({
      providers: {
        'ai-gateway': {
          apiKeyEnvVars: ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'],
          extraEnvVars: ['AI_GATEWAY_BASE_URL'],
        },
      },
      defaultProvider: 'ai-gateway',
    });
    expect(FX_AUTHENTICATION.login?.defaultProvider).toBe('vercel');
    expect(Object.keys(FX_AUTHENTICATION.login?.providers ?? {})).toEqual([
      'vercel',
      'codex',
      'grok',
    ]);
  });
});

describe('vercel login provider', () => {
  test('decodes and encodes FX_VERCEL_AUTH_JSON', () => {
    const vercel = FX_AUTHENTICATION.login!.providers.vercel;
    expect(vercel.envVars).toEqual(['FX_VERCEL_AUTH_JSON']);

    const raw = JSON.stringify({
      version: 1,
      issuer: 'https://vercel.com',
      client_id: 'cl_custom',
      access_token: 'v_access',
      refresh_token: 'v_refresh',
      expires_at_ms: 1_900_000_000_000,
      scope: 'openid offline_access',
      token_type: 'Bearer',
      team_slug: 'acme',
      team_id: 'team_abc',
    });

    const decoded = vercel.decodeEnv({ env: { FX_VERCEL_AUTH_JSON: raw } });
    expect(decoded).toEqual({
      accessToken: 'v_access',
      refreshToken: 'v_refresh',
      expiresAt: 1_900_000_000_000,
      metadata: {
        issuer: 'https://vercel.com',
        clientId: 'cl_custom',
        scope: 'openid offline_access',
        tokenType: 'Bearer',
        teamSlug: 'acme',
        teamId: 'team_abc',
      },
    });

    const encoded = vercel.encodeEnv!({ token: decoded! });
    expect(JSON.parse(encoded.FX_VERCEL_AUTH_JSON)).toEqual(JSON.parse(raw));

    expect(vercel.decodeEnv({ env: { FX_VERCEL_AUTH_JSON: 'not-json' } })).toBe(
      undefined,
    );
    expect(
      vercel.decodeEnv({
        env: {
          FX_VERCEL_AUTH_JSON: JSON.stringify({
            version: 2,
            access_token: 'x',
          }),
        },
      }),
    ).toBe(undefined);
  });

  test('resolves oauth clientId from token metadata, env, or default', () => {
    const oauth = FX_AUTHENTICATION.login!.providers.vercel.oauth!;
    expect(oauth.tokenUrl).toBe(VERCEL_OAUTH_TOKEN_URL);
    expect(oauth.requestFormat).toBe('form');
    const resolveClientId = oauth.clientId as (options: {
      token: { accessToken: string; metadata?: Record<string, string> };
      env: Record<string, string | undefined>;
    }) => string;

    expect(
      resolveClientId({
        token: { accessToken: 'a', metadata: { clientId: 'from-token' } },
        env: { FX_OAUTH_CLIENT_ID: 'from-env' },
      }),
    ).toBe('from-token');
    expect(
      resolveClientId({
        token: { accessToken: 'a' },
        env: { FX_OAUTH_CLIENT_ID: 'from-env' },
      }),
    ).toBe('from-env');
    expect(
      resolveClientId({
        token: { accessToken: 'a' },
        env: {},
      }),
    ).toBe(DEFAULT_VERCEL_OAUTH_CLIENT_ID);
  });

  test('reads and writes macOS Keychain when enabled', async () => {
    const home = await makeTempDir();
    const { keyring, entries } = createMemoryKeyring();
    entries.set(
      `${VERCEL_KEYCHAIN_SERVICE}::alice`,
      JSON.stringify({
        version: 1,
        issuer: 'https://vercel.com',
        client_id: DEFAULT_VERCEL_OAUTH_CLIENT_ID,
        access_token: 'kc_access',
        refresh_token: 'kc_refresh',
        expires_at_ms: 1_800_000_000_000,
        team_id: 'team_kc',
      }),
    );

    const store = createFxHostUserStore({
      provider: 'vercel',
      homeDirectory: home,
      platform: 'darwin',
      keyring,
    });

    const token = await store.read({ env: { USER: 'alice' } });
    expect(token).toEqual({
      accessToken: 'kc_access',
      refreshToken: 'kc_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: {
        issuer: 'https://vercel.com',
        clientId: DEFAULT_VERCEL_OAUTH_CLIENT_ID,
        teamId: 'team_kc',
      },
    });

    await store.write!({
      token: {
        ...token!,
        accessToken: 'kc_access_new',
        refreshToken: 'kc_refresh_new',
        expiresAt: 1_900_000_000_000,
      },
      env: { USER: 'alice' },
    });

    const stored = JSON.parse(
      entries.get(`${VERCEL_KEYCHAIN_SERVICE}::alice`)!,
    );
    expect(stored.access_token).toBe('kc_access_new');
    expect(stored.refresh_token).toBe('kc_refresh_new');
    expect(stored.expires_at_ms).toBe(1_900_000_000_000);
    expect(stored.team_id).toBe('team_kc');
  });

  test('uses FX_HOME/auth.json with 0o600 when keychain is disabled', async () => {
    const home = await makeTempDir();
    const fxHome = join(home, 'custom-fx');
    const { keyring } = createMemoryKeyring();
    const store = createFxHostUserStore({
      provider: 'vercel',
      homeDirectory: home,
      platform: 'darwin',
      keyring,
    });

    await store.write!({
      token: {
        accessToken: 'file_access',
        refreshToken: 'file_refresh',
        expiresAt: 1_850_000_000_000,
        metadata: { teamId: 'team_file' },
      },
      env: { FX_HOME: fxHome, FX_DISABLE_KEYCHAIN: 'true' },
    });

    const authPath = join(fxHome, 'auth.json');
    const fileStat = await stat(authPath);
    expect(fileStat.mode & 0o777).toBe(0o600);

    const token = await store.read({
      env: { FX_HOME: fxHome, FX_DISABLE_KEYCHAIN: '1' },
    });
    expect(token?.accessToken).toBe('file_access');
    expect(token?.metadata?.teamId).toBe('team_file');
  });
});

describe('codex login provider', () => {
  test('decodes fx and native Codex JSON formats from FX_CODEX_AUTH_JSON', () => {
    const codex = FX_AUTHENTICATION.login!.providers.codex;
    expect(codex.envVars).toEqual(['FX_CODEX_AUTH_JSON']);
    expect(codex.oauth).toEqual({
      tokenUrl: CODEX_OAUTH_TOKEN_URL,
      clientId: CODEX_OAUTH_CLIENT_ID,
      requestFormat: 'json',
    });

    const fxDecoded = codex.decodeEnv({
      env: {
        FX_CODEX_AUTH_JSON: JSON.stringify({
          version: 1,
          access_token: 'fx_codex_access',
          refresh_token: 'fx_codex_refresh',
          account_id: 'acct_fx',
          expires_at_ms: 1_800_000_000_000,
        }),
      },
    });
    expect(fxDecoded).toEqual({
      accessToken: 'fx_codex_access',
      refreshToken: 'fx_codex_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_fx' },
    });

    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const nativeDecoded = codex.decodeEnv({
      env: {
        FX_CODEX_AUTH_JSON: JSON.stringify({
          auth_mode: 'chatgpt',
          tokens: {
            access_token: jwt,
            refresh_token: 'native_refresh',
            account_id: 'acct_native',
          },
        }),
      },
    });
    expect(nativeDecoded).toEqual({
      accessToken: jwt,
      refreshToken: 'native_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_native' },
    });

    const legacyNativeDecoded = codex.decodeEnv({
      env: {
        FX_CODEX_AUTH_JSON: JSON.stringify({
          OPENAI_API_KEY: null,
          tokens: {
            access_token: jwt,
            refresh_token: 'legacy_refresh',
            account_id: 'acct_legacy',
          },
        }),
      },
    });
    expect(legacyNativeDecoded).toEqual({
      accessToken: jwt,
      refreshToken: 'legacy_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'acct_legacy' },
    });

    expect(
      codex.decodeEnv({
        env: {
          FX_CODEX_AUTH_JSON: JSON.stringify({
            OPENAI_API_KEY: 'sk-test',
            tokens: { access_token: jwt },
          }),
        },
      }),
    ).toBeUndefined();
  });

  test('reads and writes FX_HOME/chatgpt-auth.json and falls back to CODEX_HOME/auth.json and keyring', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    await writeFile(
      join(codexHome, 'auth.json'),
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: {
          access_token: jwt,
          refresh_token: 'codex_file_refresh',
          account_id: 'acct_codex_file',
        },
      }),
    );

    const { keyring, entries } = createMemoryKeyring();
    const store = createFxHostUserStore({
      provider: 'codex',
      homeDirectory: home,
      platform: 'darwin',
      keyring,
    });

    const fromCodexFile = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(fromCodexFile?.accessToken).toBe(jwt);
    expect(fromCodexFile?.metadata?.accountId).toBe('acct_codex_file');

    await store.write!({
      token: {
        accessToken: 'rotated_codex_access',
        refreshToken: 'rotated_codex_refresh',
        metadata: { accountId: 'acct_codex_file' },
      },
      env: { CODEX_HOME: codexHome },
    });
    const updatedCodexFile = JSON.parse(
      await readFile(join(codexHome, 'auth.json'), 'utf8'),
    );
    expect(updatedCodexFile.tokens.access_token).toBe('rotated_codex_access');
    expect(updatedCodexFile.last_refresh).toEqual(expect.any(String));

    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "keyring"\n',
    );
    const canonicalCodexHome = await realpath(codexHome);
    const keyringAccount = `cli|${createHash('sha256').update(canonicalCodexHome).digest('hex').slice(0, 16)}`;
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${keyringAccount}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: {
          access_token: jwt,
          refresh_token: 'kr_refresh',
          account_id: 'acct_kr',
        },
      }),
    );

    const fromKeyring = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(fromKeyring?.metadata?.accountId).toBe('acct_kr');

    const fxHome = join(home, 'fx-home');
    await mkdir(fxHome, { recursive: true });
    await writeFile(
      join(fxHome, 'chatgpt-auth.json'),
      JSON.stringify({
        version: 1,
        access_token: 'fx_priority_access',
        refresh_token: 'fx_priority_refresh',
        account_id: 'acct_fx_priority',
        expires_at_ms: 1_900_000_000_000,
      }),
    );

    const fromFxFile = await store.read({
      env: { FX_HOME: fxHome, CODEX_HOME: codexHome },
    });
    expect(fromFxFile?.accessToken).toBe('fx_priority_access');
  });

  test('uses Windows extended-length drive path prefix (\\\\?\\) for Codex keyring lookups', async () => {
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

    const store = createFxHostUserStore({
      provider: 'codex',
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

  test('uses Windows extended-length UNC path prefix (\\\\?\\UNC\\) for Codex keyring lookups', async () => {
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

    const store = createFxHostUserStore({
      provider: 'codex',
      homeDirectory: home,
      platform: 'win32',
      keyring,
      resolveRealpath: async () => winUncPath,
    });

    const token = await store.read({ env: { CODEX_HOME: codexHome } });
    expect(token?.accessToken).toBe(jwt);
    expect(token?.metadata?.accountId).toBe('acct_win_unc');
  });

  test('does not double-prefix already-prefixed Windows paths and falls back when realpath fails', async () => {
    const home = await makeTempDir();
    const codexHome = join(home, 'codex-home');
    await mkdir(codexHome, { recursive: true });
    await writeFile(
      join(codexHome, 'config.toml'),
      'cli_auth_credentials_store = "keyring"\n',
    );

    const jwt = makeJwt({ payload: { exp: 1_800_000_000 } });
    const prefixedPath = '\\\\?\\C:\\Users\\me\\.codex';
    const prefixedAccount = `cli|${createHash('sha256')
      .update(prefixedPath)
      .digest('hex')
      .slice(0, 16)}`;
    const fallbackAccount = `cli|${createHash('sha256')
      .update(codexHome)
      .digest('hex')
      .slice(0, 16)}`;

    const { keyring, entries } = createMemoryKeyring();
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${prefixedAccount}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: jwt, account_id: 'acct_prefixed' },
      }),
    );
    entries.set(
      `${CODEX_KEYRING_SERVICE}::${fallbackAccount}`,
      JSON.stringify({
        auth_mode: 'chatgpt',
        tokens: { access_token: jwt, account_id: 'acct_fallback' },
      }),
    );

    const prefixedStore = createFxHostUserStore({
      provider: 'codex',
      homeDirectory: home,
      platform: 'win32',
      keyring,
      resolveRealpath: async () => prefixedPath,
    });
    expect(
      (await prefixedStore.read({ env: { CODEX_HOME: codexHome } }))?.metadata
        ?.accountId,
    ).toBe('acct_prefixed');

    const fallbackStore = createFxHostUserStore({
      provider: 'codex',
      homeDirectory: home,
      platform: 'win32',
      keyring,
      resolveRealpath: async () => {
        throw new Error('ENOENT');
      },
    });
    expect(
      (await fallbackStore.read({ env: { CODEX_HOME: codexHome } }))?.metadata
        ?.accountId,
    ).toBe('acct_fallback');
  });
});

describe('grok login provider', () => {
  test('decodes fx and Grok CLI formats from FX_GROK_AUTH_JSON', () => {
    const grok = FX_AUTHENTICATION.login!.providers.grok;
    expect(grok.envVars).toEqual(['FX_GROK_AUTH_JSON']);
    expect(grok.oauth?.clientId).toBe(GROK_OAUTH_CLIENT_ID);
    expect(grok.oauth?.requestFormat).toBe('form');

    const fxDecoded = grok.decodeEnv({
      env: {
        FX_GROK_AUTH_JSON: JSON.stringify({
          version: 1,
          access_token: 'fx_grok_access',
          refresh_token: 'fx_grok_refresh',
          account_id: 'user_fx',
          expires_at_ms: 1_800_000_000_000,
          issuer: 'https://custom.auth.x.ai',
        }),
      },
    });
    expect(fxDecoded).toEqual({
      accessToken: 'fx_grok_access',
      refreshToken: 'fx_grok_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: {
        accountId: 'user_fx',
        issuer: 'https://custom.auth.x.ai',
      },
    });

    const scope = `${DEFAULT_GROK_ISSUER}::${GROK_OAUTH_CLIENT_ID}`;
    const nativeDecoded = grok.decodeEnv({
      env: {
        FX_GROK_AUTH_JSON: JSON.stringify({
          [scope]: {
            key: 'grok_native_access',
            refresh_token: 'grok_native_refresh',
            user_id: 'user_native',
            expires_at: '2027-01-01T00:00:00.000Z',
          },
        }),
      },
    });
    expect(nativeDecoded).toEqual({
      accessToken: 'grok_native_access',
      refreshToken: 'grok_native_refresh',
      expiresAt: Date.parse('2027-01-01T00:00:00.000Z'),
      metadata: { accountId: 'user_native' },
    });
  });

  test('discovers OAuth token_endpoint via OIDC well-known configuration', async () => {
    const tokenUrlResolver = FX_AUTHENTICATION.login!.providers.grok.oauth!
      .tokenUrl as (options: {
      token: { accessToken: string; metadata?: Record<string, string> };
      fetch: typeof globalThis.fetch;
    }) => Promise<string>;

    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(
          JSON.stringify({ token_endpoint: 'https://auth.x.ai/oauth2/token' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );

    const discovered = await tokenUrlResolver({
      token: { accessToken: 'a' },
      fetch,
    });
    expect(discovered).toBe('https://auth.x.ai/oauth2/token');
    expect(fetch).toHaveBeenCalledWith(
      `${DEFAULT_GROK_ISSUER}/.well-known/openid-configuration`,
      { headers: { accept: 'application/json' } },
    );

    const customIssuerResult = await tokenUrlResolver({
      token: {
        accessToken: 'a',
        metadata: { issuer: 'https://staging.auth.x.ai/' },
      },
      fetch,
    });
    expect(customIssuerResult).toBe('https://auth.x.ai/oauth2/token');
    expect(fetch).toHaveBeenLastCalledWith(
      'https://staging.auth.x.ai/.well-known/openid-configuration',
      { headers: { accept: 'application/json' } },
    );
  });

  test('reads and writes FX_HOME/grok-auth.json and falls back to GROK_HOME/auth.json', async () => {
    const home = await makeTempDir();
    const grokHome = join(home, 'grok-home');
    await mkdir(grokHome, { recursive: true });
    const scope = `${DEFAULT_GROK_ISSUER}::${GROK_OAUTH_CLIENT_ID}`;
    await writeFile(
      join(grokHome, 'auth.json'),
      JSON.stringify({
        [scope]: {
          key: 'grok_file_key',
          refresh_token: 'grok_file_refresh',
          user_id: 'user_grok_file',
          expires_at: 1_800_000_000,
        },
      }),
    );

    const store = createFxHostUserStore({
      provider: 'grok',
      homeDirectory: home,
      platform: 'linux',
    });

    const fromGrokFile = await store.read({ env: { GROK_HOME: grokHome } });
    expect(fromGrokFile).toEqual({
      accessToken: 'grok_file_key',
      refreshToken: 'grok_file_refresh',
      expiresAt: 1_800_000_000_000,
      metadata: { accountId: 'user_grok_file' },
    });

    await store.write!({
      token: {
        accessToken: 'grok_rotated_key',
        refreshToken: 'grok_rotated_refresh',
        expiresAt: 1_900_000_000_000,
        metadata: { accountId: 'user_grok_file' },
      },
      env: { GROK_HOME: grokHome },
    });

    const updatedGrokFile = JSON.parse(
      await readFile(join(grokHome, 'auth.json'), 'utf8'),
    );
    expect(updatedGrokFile[scope].key).toBe('grok_rotated_key');
    expect(updatedGrokFile[scope].expires_at).toBe(
      new Date(1_900_000_000_000).toISOString(),
    );
  });
});
