import * as childProcess from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClaudeCodeRequestTransformations,
  resolveClaudeCodeAuthenticationMode,
  resolveClaudeCodeEnv,
} from './claude-code-auth';
import {
  readClaudeCodeSubscription,
  resolveClaudeCodeAuthentication,
} from './claude-code-subscription';

const noHelper = () => undefined;

vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof childProcess>();
  return {
    ...actual,
    execFileSync: vi.fn(actual.execFileSync),
    execSync: vi.fn(actual.execSync),
  };
});

describe('resolveClaudeCodeEnv', () => {
  it('pins direct anthropic auth when selected', () => {
    const env = resolveClaudeCodeEnv(
      'direct',
      { ANTHROPIC_API_KEY: 'sk-direct', AI_GATEWAY_API_KEY: 'gw-key' },
      { readApiKeyHelper: noHelper },
    );
    expect(env).toEqual({ ANTHROPIC_API_KEY: 'sk-direct' });
  });

  it('uses ANTHROPIC_* env in direct mode', () => {
    const env = resolveClaudeCodeEnv(
      'direct',
      {
        ANTHROPIC_API_KEY: 'sk-process',
        ANTHROPIC_BASE_URL: 'https://api.example.com',
      },
      { readApiKeyHelper: noHelper },
    );
    expect(env).toEqual({
      ANTHROPIC_API_KEY: 'sk-process',
      ANTHROPIC_BASE_URL: 'https://api.example.com',
    });
  });

  it('routes through the gateway when gateway mode is selected', () => {
    const env = resolveClaudeCodeEnv(
      'ai-gateway',
      { AI_GATEWAY_API_KEY: 'gw-explicit' },
      { readApiKeyHelper: noHelper },
    );
    expect(env.AI_GATEWAY_API_KEY).toBe('gw-explicit');
    expect(env.ANTHROPIC_API_KEY).toBe('gw-explicit');
    expect(env.ANTHROPIC_BASE_URL).toBe('https://ai-gateway.vercel.sh');
  });

  it('uses gateway auth from the environment', () => {
    const env = resolveClaudeCodeEnv(
      'ai-gateway',
      {
        AI_GATEWAY_BASE_URL: 'https://gw.example',
        VERCEL_OIDC_TOKEN: 'oidc-env',
      },
      { readApiKeyHelper: noHelper },
    );
    expect(env).toEqual({
      AI_GATEWAY_API_KEY: 'oidc-env',
      ANTHROPIC_API_KEY: 'oidc-env',
      AI_GATEWAY_BASE_URL: 'https://gw.example',
      ANTHROPIC_BASE_URL: 'https://gw.example',
    });
  });

  it('auto-detects gateway when AI_GATEWAY_API_KEY is set', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      { AI_GATEWAY_API_KEY: 'gw-auto' },
      { readApiKeyHelper: noHelper },
    );
    expect(env.AI_GATEWAY_API_KEY).toBe('gw-auto');
    expect(env.ANTHROPIC_API_KEY).toBe('gw-auto');
  });

  it('auto-detects gateway when VERCEL_OIDC_TOKEN is set', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      { VERCEL_OIDC_TOKEN: 'oidc-auto' },
      { readApiKeyHelper: noHelper },
    );
    expect(env.AI_GATEWAY_API_KEY).toBe('oidc-auto');
    expect(env.ANTHROPIC_API_KEY).toBe('oidc-auto');
    expect(env.AI_GATEWAY_BASE_URL).toBe('https://ai-gateway.vercel.sh');
    expect(env.ANTHROPIC_BASE_URL).toBe('https://ai-gateway.vercel.sh');
  });

  it('auto-detects direct anthropic when only ANTHROPIC_API_KEY is set', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      { ANTHROPIC_API_KEY: 'sk-auto' },
      { readApiKeyHelper: noHelper },
    );
    expect(env).toEqual({ ANTHROPIC_API_KEY: 'sk-auto' });
  });

  it('uses a supplied authentication environment without ambient or helper fallback', () => {
    const helper = vi.fn(() => 'helper-key');
    const auth = { ANTHROPIC_API_KEY: 'programmatic-anthropic-key' };

    expect(
      resolveClaudeCodeEnv(
        auth,
        { AI_GATEWAY_API_KEY: 'ambient-gateway-key' },
        { readApiKeyHelper: helper },
      ),
    ).toEqual({ ANTHROPIC_API_KEY: 'programmatic-anthropic-key' });
    expect(helper).not.toHaveBeenCalled();
    expect(
      resolveClaudeCodeAuthenticationMode(auth, {
        AI_GATEWAY_API_KEY: 'ambient-gateway-key',
      }),
    ).toBe('direct');
  });

  it('rejects nested authentication objects before reading ambient credentials', () => {
    const auth = { anthropic: { apiKey: 'legacy-key' } } as never;

    expect(() =>
      resolveClaudeCodeEnv(
        auth,
        { AI_GATEWAY_API_KEY: 'ambient-gateway-key' },
        { readApiKeyHelper: noHelper },
      ),
    ).toThrow(
      'Invalid auth: expected an authentication mode or a flat record with string values.',
    );
    expect(() =>
      resolveClaudeCodeAuthenticationMode(auth, {
        AI_GATEWAY_API_KEY: 'ambient-gateway-key',
      }),
    ).toThrow(
      'Invalid auth: expected an authentication mode or a flat record with string values.',
    );
  });

  it('forwards host ANTHROPIC_BASE_URL alongside the api key', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      {
        ANTHROPIC_API_KEY: 'sk-auto',
        ANTHROPIC_BASE_URL: 'https://ai-gateway.vercel.sh',
      },
      { readApiKeyHelper: noHelper },
    );
    expect(env).toEqual({
      ANTHROPIC_API_KEY: 'sk-auto',
      ANTHROPIC_BASE_URL: 'https://ai-gateway.vercel.sh',
    });
  });

  it('forwards a base URL alongside the apiKeyHelper-supplied credentials', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      { ANTHROPIC_BASE_URL: 'https://ai-gateway.vercel.sh' },
      { readApiKeyHelper: () => 'vck_from_helper' },
    );
    expect(env).toEqual({
      ANTHROPIC_API_KEY: 'vck_from_helper',
      ANTHROPIC_AUTH_TOKEN: 'vck_from_helper',
      ANTHROPIC_BASE_URL: 'https://ai-gateway.vercel.sh',
    });
  });

  it('populates both ANTHROPIC_API_KEY and ANTHROPIC_AUTH_TOKEN from the apiKeyHelper', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      {},
      { readApiKeyHelper: () => 'vck_from_helper' },
    );
    expect(env).toEqual({
      ANTHROPIC_API_KEY: 'vck_from_helper',
      ANTHROPIC_AUTH_TOKEN: 'vck_from_helper',
    });
  });

  it('prefers a static ANTHROPIC_API_KEY over the apiKeyHelper', () => {
    const helper = vi.fn(() => 'sk-from-helper');
    const env = resolveClaudeCodeEnv(
      undefined,
      { ANTHROPIC_API_KEY: 'sk-static' },
      { readApiKeyHelper: helper },
    );
    expect(env.ANTHROPIC_API_KEY).toBe('sk-static');
  });

  it('returns an empty env when nothing is configured', () => {
    const env = resolveClaudeCodeEnv(
      undefined,
      {},
      {
        readApiKeyHelper: noHelper,
      },
    );
    expect(env).toEqual({});
  });

  it('supports string authentication modes', () => {
    expect(
      resolveClaudeCodeEnv(
        'direct',
        { ANTHROPIC_API_KEY: 'sk-direct' },
        { readApiKeyHelper: noHelper },
      ),
    ).toEqual({ ANTHROPIC_API_KEY: 'sk-direct' });

    expect(
      resolveClaudeCodeEnv(
        'ai-gateway',
        { AI_GATEWAY_API_KEY: 'gw-mode' },
        { readApiKeyHelper: noHelper },
      ),
    ).toEqual({
      AI_GATEWAY_API_KEY: 'gw-mode',
      ANTHROPIC_API_KEY: 'gw-mode',
      AI_GATEWAY_BASE_URL: 'https://ai-gateway.vercel.sh',
      ANTHROPIC_BASE_URL: 'https://ai-gateway.vercel.sh',
    });
  });
});

describe('default apiKeyHelper reader', () => {
  let homeDirectory: string;
  let emptyPathDirectory: string;

  beforeEach(async () => {
    homeDirectory = await mkdtemp(join(tmpdir(), 'claude-code-auth-'));
    emptyPathDirectory = await mkdtemp(join(tmpdir(), 'claude-code-path-'));
    await mkdir(join(homeDirectory, '.claude'));
    vi.stubEnv('HOME', homeDirectory);
    vi.stubEnv('USERPROFILE', homeDirectory);
    // No `sh` on PATH, as in a PowerShell or cmd session on Windows.
    vi.stubEnv('PATH', emptyPathDirectory);
  });

  afterEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    await rm(homeDirectory, { recursive: true, force: true });
    await rm(emptyPathDirectory, { recursive: true, force: true });
  });

  async function writeApiKeyHelper(command: string) {
    await writeFile(
      join(homeDirectory, '.claude', 'settings.json'),
      JSON.stringify({ apiKeyHelper: command }),
    );
  }

  it('falls back to the system shell when sh is not on PATH', async () => {
    await writeApiKeyHelper('echo sk-from-helper');

    expect(resolveClaudeCodeEnv(undefined, {})).toEqual({
      ANTHROPIC_API_KEY: 'sk-from-helper',
      ANTHROPIC_AUTH_TOKEN: 'sk-from-helper',
    });
  });

  it('reads the apiKeyHelper from CLAUDE_CONFIG_DIR when it is set', async () => {
    await writeApiKeyHelper('echo sk-from-default-config-dir');
    const configDirectory = await mkdtemp(join(tmpdir(), 'claude-config-'));
    try {
      await writeFile(
        join(configDirectory, 'settings.json'),
        JSON.stringify({ apiKeyHelper: 'echo sk-from-claude-config-dir' }),
      );

      expect(
        resolveClaudeCodeEnv(undefined, { CLAUDE_CONFIG_DIR: configDirectory }),
      ).toEqual({
        ANTHROPIC_API_KEY: 'sk-from-claude-config-dir',
        ANTHROPIC_AUTH_TOKEN: 'sk-from-claude-config-dir',
      });
    } finally {
      await rm(configDirectory, { recursive: true, force: true });
    }
  });

  it('ignores an apiKeyHelper command that fails', async () => {
    await writeApiKeyHelper('exit 1');

    expect(resolveClaudeCodeEnv(undefined, {})).toEqual({});
  });

  it('preserves sh-based helpers when sh is available', async () => {
    const command = 'printf "%s" "${HELPER_KEY:-sk-from-sh}"';
    await writeApiKeyHelper(command);
    const sh = vi
      .mocked(childProcess.execFileSync)
      .mockReturnValueOnce('sk-from-sh\n');
    const systemShell = vi.mocked(childProcess.execSync);

    expect(resolveClaudeCodeEnv(undefined, {})).toEqual({
      ANTHROPIC_API_KEY: 'sk-from-sh',
      ANTHROPIC_AUTH_TOKEN: 'sk-from-sh',
    });
    expect(sh).toHaveBeenCalledExactlyOnceWith('sh', ['-c', command], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    expect(systemShell).not.toHaveBeenCalled();
  });

  it.each([1, 127])(
    'does not retry a helper that exits with status %s',
    async status => {
      await writeApiKeyHelper('exit ' + status);
      const sh = vi
        .mocked(childProcess.execFileSync)
        .mockImplementationOnce(() => {
          throw Object.assign(new Error('Command failed'), { status });
        });
      const systemShell = vi.mocked(childProcess.execSync);

      expect(resolveClaudeCodeEnv(undefined, {})).toEqual({});
      expect(sh).toHaveBeenCalledOnce();
      expect(systemShell).not.toHaveBeenCalled();
    },
  );

  it('does not fall back when sh cannot be launched due to permissions', async () => {
    await writeApiKeyHelper('echo sk-from-helper');
    vi.mocked(childProcess.execFileSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('spawnSync sh EACCES'), { code: 'EACCES' });
    });
    const systemShell = vi.mocked(childProcess.execSync);

    expect(resolveClaudeCodeEnv(undefined, {})).toEqual({});
    expect(systemShell).not.toHaveBeenCalled();
  });
});

describe('resolveClaudeCodeAuthentication', () => {
  it('does not inspect native storage in Gateway mode', async () => {
    const readSubscription = vi.fn();
    await resolveClaudeCodeAuthentication({
      auth: 'ai-gateway',
      processEnv: { AI_GATEWAY_API_KEY: 'gateway' },
      readSubscription,
    });
    expect(readSubscription).not.toHaveBeenCalled();
  });

  it('prefers an explicit process OAuth token over native storage', async () => {
    const readSubscription = vi.fn();
    await expect(
      resolveClaudeCodeAuthentication({
        auth: 'direct',
        processEnv: { CLAUDE_CODE_OAUTH_TOKEN: 'process-oauth-token' },
        readSubscription,
      }),
    ).resolves.toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'process-oauth-token',
    });
    expect(readSubscription).not.toHaveBeenCalled();
  });

  it('uses a supplied OAuth authentication environment without ambient or native discovery', async () => {
    const readSubscription = vi.fn();
    await expect(
      resolveClaudeCodeAuthentication({
        auth: { CLAUDE_CODE_OAUTH_TOKEN: 'supplied-oauth-token' },
        processEnv: { AI_GATEWAY_API_KEY: 'ambient-gateway-key' },
        readSubscription,
      }),
    ).resolves.toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'supplied-oauth-token',
    });
    expect(readSubscription).not.toHaveBeenCalled();
  });

  it('uses native storage after direct environment credentials', async () => {
    const readSubscription = vi.fn(async () => ({
      CLAUDE_CODE_OAUTH_TOKEN: 'subscription-access-token',
    }));
    await expect(
      resolveClaudeCodeAuthentication({
        auth: 'direct',
        processEnv: {},
        readSubscription,
      }),
    ).resolves.toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'subscription-access-token',
    });
  });

  it('refreshes and persists file-backed Claude credentials', async () => {
    const configDirectory = await mkdtemp(join(tmpdir(), 'claude-auth-'));
    const credentialPath = join(configDirectory, '.credentials.json');
    await writeFile(
      credentialPath,
      JSON.stringify({
        preserved: true,
        claudeAiOauth: {
          accessToken: 'old-access-token',
          refreshToken: 'old-refresh-token',
          expiresAt: Date.now() + 60_000,
        },
      }),
    );
    const fetch = vi.fn(async () =>
      Response.json({
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
        expires_in: 3600,
      }),
    );

    await expect(
      readClaudeCodeSubscription({
        env: { CLAUDE_CONFIG_DIR: configDirectory },
        fetch,
      }),
    ).resolves.toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'new-access-token',
      ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
    });
    expect(JSON.parse(await readFile(credentialPath, 'utf8'))).toMatchObject({
      preserved: true,
      claudeAiOauth: {
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
      },
    });
  });
});

describe('resolveClaudeCodeAuthenticationMode', () => {
  it('preserves direct auth despite ambient Gateway credentials', () => {
    expect(
      resolveClaudeCodeAuthenticationMode('direct', {
        AI_GATEWAY_API_KEY: 'gateway-key',
      }),
    ).toBe('direct');
  });

  it('resolves ambient Gateway credentials to Gateway auth', () => {
    expect(
      resolveClaudeCodeAuthenticationMode(undefined, {
        VERCEL_OIDC_TOKEN: 'oidc-token',
      }),
    ).toBe('ai-gateway');
  });
});

describe('createClaudeCodeRequestTransformations', () => {
  it('injects Anthropic API key and auth token headers at the configured endpoint', () => {
    expect(
      createClaudeCodeRequestTransformations({
        env: {
          ANTHROPIC_API_KEY: 'api-secret',
          ANTHROPIC_AUTH_TOKEN: 'token-secret',
          ANTHROPIC_BASE_URL: 'https://anthropic.example/v1',
        },
        sandboxEnv: {
          ANTHROPIC_API_KEY: 'sandbox-api-secret',
          ANTHROPIC_AUTH_TOKEN: 'sandbox-token-secret',
        },
        auth: 'direct',
      }),
    ).toEqual([
      {
        match: {
          host: 'anthropic.example',
          path: { startsWith: '/v1' },
          headers: [
            {
              key: { exact: 'x-api-key' },
              value: { exact: 'sandbox-api-secret' },
            },
          ],
        },
        transform: {
          headers: { 'x-api-key': 'api-secret' },
        },
      },
      {
        match: {
          host: 'anthropic.example',
          path: { startsWith: '/v1' },
          headers: [
            {
              key: { exact: 'Authorization' },
              value: { exact: 'Bearer sandbox-token-secret' },
            },
          ],
        },
        transform: {
          headers: { Authorization: 'Bearer token-secret' },
        },
      },
    ]);
  });

  it('uses the resolved Gateway route', () => {
    expect(
      createClaudeCodeRequestTransformations({
        env: {
          ANTHROPIC_API_KEY: 'gateway-secret',
          ANTHROPIC_BASE_URL: 'https://gateway.example',
        },
        sandboxEnv: {
          ANTHROPIC_API_KEY: 'sandbox-gateway-secret',
        },
        auth: 'ai-gateway',
      }),
    ).toEqual([
      {
        match: {
          host: 'gateway.example',
          headers: [
            {
              key: { exact: 'x-api-key' },
              value: { exact: 'sandbox-gateway-secret' },
            },
          ],
        },
        transform: { headers: { 'x-api-key': 'gateway-secret' } },
      },
    ]);
  });
});
