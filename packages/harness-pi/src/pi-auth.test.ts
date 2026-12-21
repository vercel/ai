import { parseJSON } from '@ai-sdk/provider-utils';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  PI_AUTHENTICATION,
  PI_AUTH_JSON_ENV,
  PI_CODING_AGENT_DIR_ENV,
  resolveDirectProviderBaseUrl,
  resolvePiAuthFilePath,
} from './pi-auth';

describe('PI_AUTHENTICATION', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true });
    }
  });

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'pi-auth-test-'));
    tempDirs.push(dir);
    return dir;
  }

  test('declares direct providers with anthropic as default', () => {
    expect(PI_AUTHENTICATION.direct?.defaultProvider).toBe('anthropic');
    expect(Object.keys(PI_AUTHENTICATION.direct?.providers ?? {})).toEqual([
      'anthropic',
      'openai',
      'google',
      'xai',
      'groq',
      'mistral',
      'openrouter',
    ]);
    expect(PI_AUTHENTICATION.direct?.providers.anthropic).toEqual({
      apiKeyEnvVars: ['ANTHROPIC_API_KEY'],
      extraEnvVars: ['ANTHROPIC_BASE_URL'],
    });
    expect(PI_AUTHENTICATION.direct?.providers.openai).toEqual({
      apiKeyEnvVars: ['OPENAI_API_KEY'],
      extraEnvVars: ['OPENAI_BASE_URL'],
    });
  });

  test('declares login providers and OAuth refresh configurations', () => {
    const loginProviders = PI_AUTHENTICATION.login?.providers;
    expect(Object.keys(loginProviders ?? {})).toEqual([
      'anthropic',
      'openai-codex',
      'github-copilot',
    ]);
    expect(loginProviders?.anthropic?.envVars).toEqual([PI_AUTH_JSON_ENV]);
    expect(loginProviders?.anthropic?.oauth).toEqual({
      tokenUrl: 'https://platform.claude.com/v1/oauth/token',
      clientId: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
      requestFormat: 'json',
    });
    expect(loginProviders?.['openai-codex']?.oauth).toEqual({
      tokenUrl: 'https://auth.openai.com/oauth/token',
      clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
      requestFormat: 'json',
    });
    expect(loginProviders?.['github-copilot']?.oauth).toBeUndefined();
  });

  test('decodes and encodes PI_AUTH_JSON oauth credentials', async () => {
    const spec = PI_AUTHENTICATION.login!.providers.anthropic;
    const raw = JSON.stringify({
      anthropic: {
        type: 'oauth',
        access: 'access-123',
        refresh: 'refresh-456',
        expires: 1_900_000_000_000,
        accountId: 'acct-1',
      },
    });

    const decoded = spec.decodeEnv({ env: { [PI_AUTH_JSON_ENV]: raw } });
    expect(decoded).toEqual({
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresAt: 1_900_000_000_000,
      metadata: { accountId: 'acct-1' },
    });

    const encoded = spec.encodeEnv!({ token: decoded! });
    const parsed = await parseJSON({ text: encoded[PI_AUTH_JSON_ENV] });
    expect(parsed).toEqual({
      anthropic: {
        type: 'oauth',
        access: 'access-123',
        refresh: 'refresh-456',
        expires: 1_900_000_000_000,
        accountId: 'acct-1',
      },
    });
  });

  test('returns undefined when PI_AUTH_JSON is missing, invalid, or non-oauth', () => {
    const spec = PI_AUTHENTICATION.login!.providers.anthropic;

    expect(spec.decodeEnv({ env: {} })).toBeUndefined();
    expect(
      spec.decodeEnv({ env: { [PI_AUTH_JSON_ENV]: 'not-json' } }),
    ).toBeUndefined();
    expect(
      spec.decodeEnv({
        env: {
          [PI_AUTH_JSON_ENV]: JSON.stringify({
            anthropic: { type: 'api_key', key: 'sk-123' },
          }),
        },
      }),
    ).toBeUndefined();
    expect(
      spec.decodeEnv({
        env: {
          [PI_AUTH_JSON_ENV]: JSON.stringify({
            'openai-codex': { type: 'oauth', access: 'other-token' },
          }),
        },
      }),
    ).toBeUndefined();
  });

  test('resolves auth.json path from PI_CODING_AGENT_DIR or HOME', () => {
    expect(
      resolvePiAuthFilePath({
        env: { [PI_CODING_AGENT_DIR_ENV]: '/custom/pi-dir', HOME: '/home/u' },
      }),
    ).toBe('/custom/pi-dir/auth.json');

    expect(
      resolvePiAuthFilePath({
        env: { HOME: '/home/u' },
      }),
    ).toBe('/home/u/.pi/agent/auth.json');
  });

  test('expands a leading ~ in PI_CODING_AGENT_DIR against HOME', () => {
    expect(
      resolvePiAuthFilePath({
        env: { [PI_CODING_AGENT_DIR_ENV]: '~', HOME: '/home/u' },
      }),
    ).toBe(join('/home/u', 'auth.json'));

    expect(
      resolvePiAuthFilePath({
        env: { [PI_CODING_AGENT_DIR_ENV]: '~/.pi-work', HOME: '/home/u' },
      }),
    ).toBe(join('/home/u', '.pi-work', 'auth.json'));

    if (process.platform === 'win32') {
      expect(
        resolvePiAuthFilePath({
          env: {
            [PI_CODING_AGENT_DIR_ENV]: '~\\.pi-work',
            HOME: 'C:\\Users\\u',
          },
        }),
      ).toBe(join('C:\\Users\\u', '.pi-work', 'auth.json'));
    }

    // relative paths and named-user paths are left unexpanded
    expect(
      resolvePiAuthFilePath({
        env: { [PI_CODING_AGENT_DIR_ENV]: 'relative/dir', HOME: '/home/u' },
      }),
    ).toBe(join('relative/dir', 'auth.json'));

    expect(
      resolvePiAuthFilePath({
        env: { [PI_CODING_AGENT_DIR_ENV]: '~other/dir', HOME: '/home/u' },
      }),
    ).toBe(join('~other/dir', 'auth.json'));
  });

  test('hostUserStore.write expands ~ in PI_CODING_AGENT_DIR and writes under HOME', async () => {
    const home = await createTempDir();
    const env = {
      [PI_CODING_AGENT_DIR_ENV]: '~/pi-auth-expanded',
      HOME: home,
    };
    const anthropicStore =
      PI_AUTHENTICATION.login!.providers.anthropic.hostUserStore!;

    await anthropicStore.write!({
      env,
      token: { accessToken: 'home-access' },
    });

    const authPath = join(home, 'pi-auth-expanded', 'auth.json');
    const written = await parseJSON({ text: await readFile(authPath, 'utf8') });
    expect(written).toEqual({
      anthropic: { type: 'oauth', access: 'home-access' },
    });
  });

  test('hostUserStore reads and atomically writes auth.json with 0600 permissions while preserving siblings', async () => {
    const dir = await createTempDir();
    const authPath = join(dir, 'auth.json');
    const env = { [PI_CODING_AGENT_DIR_ENV]: dir };
    const anthropicStore =
      PI_AUTHENTICATION.login!.providers.anthropic.hostUserStore!;

    expect(await anthropicStore.read({ env })).toBeUndefined();

    await writeFile(
      authPath,
      JSON.stringify({
        'openai-codex': {
          type: 'oauth',
          access: 'codex-access',
          refresh: 'codex-refresh',
          expires: 1_800_000_000_000,
        },
        anthropic: {
          type: 'oauth',
          access: 'old-access',
          refresh: 'old-refresh',
          expires: 1_700_000_000_000,
          extraList: ['a', 'b'],
        },
      }),
      'utf8',
    );

    expect(await anthropicStore.read({ env })).toEqual({
      accessToken: 'old-access',
      refreshToken: 'old-refresh',
      expiresAt: 1_700_000_000_000,
    });

    await anthropicStore.write!({
      env,
      token: {
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        expiresAt: 2_000_000_000_000,
        metadata: { accountId: 'acct-9' },
      },
    });

    const fileStats = await stat(authPath);
    expect(fileStats.mode & 0o777).toBe(0o600);

    const written = await parseJSON({ text: await readFile(authPath, 'utf8') });
    expect(written).toEqual({
      'openai-codex': {
        type: 'oauth',
        access: 'codex-access',
        refresh: 'codex-refresh',
        expires: 1_800_000_000_000,
      },
      anthropic: {
        type: 'oauth',
        access: 'new-access',
        refresh: 'new-refresh',
        expires: 2_000_000_000_000,
        accountId: 'acct-9',
        extraList: ['a', 'b'],
      },
    });

    expect(await anthropicStore.read({ env })).toEqual({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      expiresAt: 2_000_000_000_000,
      metadata: { accountId: 'acct-9' },
    });
  });

  test('resolves custom direct provider base URLs from env', () => {
    expect(
      resolveDirectProviderBaseUrl({
        provider: 'anthropic',
        env: { ANTHROPIC_BASE_URL: 'https://anthropic.proxy.example.com' },
      }),
    ).toBe('https://anthropic.proxy.example.com');

    expect(
      resolveDirectProviderBaseUrl({
        provider: 'google',
        env: {
          GOOGLE_GENERATIVE_AI_BASE_URL: 'https://gemini.proxy.example.com',
        },
      }),
    ).toBe('https://gemini.proxy.example.com');

    expect(
      resolveDirectProviderBaseUrl({
        provider: 'openai',
        env: {},
      }),
    ).toBeUndefined();
  });
});
