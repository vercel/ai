import type { HarnessV2ResolvedAuthentication } from '@ai-sdk/harness';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  FX_CLIENT_APP,
  FX_GATEWAY_ORIGIN,
  createFxModelRuntime,
} from './fx-model-runtime';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createFxModelRuntime', () => {
  test('sends AI Gateway requests to the configured base URL with client headers', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('ok'),
    );
    const runtime = createFxModelRuntime({
      authentication: {
        mode: 'ai-gateway',
        apiKey: 'test-key',
        baseUrl: 'https://gateway.example/proxy',
      },
      fetch,
    });

    expect(runtime.provider).toBe('gateway');
    if (runtime.provider !== 'gateway') throw new Error('expected gateway');
    expect(runtime.apiKey).toBe('test-key');

    await runtime.fetch('https://ai-gateway.vercel.sh/v4/ai/language-model', {
      method: 'POST',
      headers: { authorization: 'Bearer test-key' },
      body: '{}',
    });
    await runtime.fetch('https://example.com/other');

    const calls = fetch.mock.calls;
    expect(calls.map(([url]) => String(url))).toEqual([
      'https://gateway.example/proxy/v4/ai/language-model',
      'https://example.com/other',
    ]);
    const headers = new Headers(calls[0]![1]?.headers);
    expect(calls[0]![1]?.method).toBe('POST');
    expect(headers.get('authorization')).toBe('Bearer test-key');
    expect(headers.get('user-agent')).toBe(FX_CLIENT_APP);
    expect(headers.get('x-client-app')).toBe(FX_CLIENT_APP);
    expect(headers.get('x-vercel-team-id')).toBeNull();
  });

  test('supports direct mode with optional AI_GATEWAY_BASE_URL', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('ok'),
    );
    const customRuntime = createFxModelRuntime({
      authentication: {
        mode: 'direct',
        provider: 'ai-gateway',
        apiKey: 'direct-key',
        env: { AI_GATEWAY_BASE_URL: 'https://custom.gateway.example' },
      },
      fetch,
    });

    await customRuntime.fetch(
      'https://ai-gateway.vercel.sh/v4/ai/language-model',
      { method: 'POST' },
    );

    const defaultRuntime = createFxModelRuntime({
      authentication: {
        mode: 'direct',
        provider: 'ai-gateway',
        apiKey: 'direct-key-2',
        env: {},
      },
      fetch,
    });

    await defaultRuntime.fetch(
      'https://ai-gateway.vercel.sh/v4/ai/language-model',
      { method: 'POST' },
    );

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://custom.gateway.example/v4/ai/language-model',
      `${FX_GATEWAY_ORIGIN}/v4/ai/language-model`,
    ]);
  });

  test('supports vercel login mode and attaches x-vercel-team-id to gateway requests', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('ok'),
    );
    const runtime = createFxModelRuntime({
      authentication: {
        mode: 'login',
        provider: 'vercel',
        token: {
          accessToken: 'vercel-access-token',
          metadata: { teamId: 'team_123' },
        },
      },
      fetch,
    });

    expect(runtime.provider).toBe('gateway');
    if (runtime.provider !== 'gateway') throw new Error('expected gateway');
    expect(runtime.apiKey).toBe('vercel-access-token');

    await runtime.fetch('https://ai-gateway.vercel.sh/v4/ai/language-model', {
      method: 'POST',
    });
    await runtime.fetch('https://example.com/other');

    const gatewayHeaders = new Headers(fetch.mock.calls[0]![1]?.headers);
    expect(gatewayHeaders.get('x-vercel-team-id')).toBe('team_123');
    expect(gatewayHeaders.get('user-agent')).toBe(FX_CLIENT_APP);
    expect(gatewayHeaders.get('x-client-app')).toBe(FX_CLIENT_APP);

    const otherHeaders = new Headers(fetch.mock.calls[1]![1]?.headers);
    expect(otherHeaders.get('x-vercel-team-id')).toBeNull();
  });

  test('supports codex and grok login modes and refreshes expiring tokens', async () => {
    const futureExpiry = Date.now() + 60 * 60 * 1000;
    const expiringExpiry = Date.now() + 10 * 1000;
    const refresh = vi.fn(async () => ({
      accessToken: 'refreshed-access',
      refreshToken: 'refreshed-refresh',
      expiresAt: futureExpiry,
      metadata: { accountId: 'acct_1' },
    }));

    const codexRuntime = createFxModelRuntime({
      authentication: {
        mode: 'login',
        provider: 'codex',
        token: {
          accessToken: 'initial-access',
          refreshToken: 'initial-refresh',
          expiresAt: expiringExpiry,
          metadata: { accountId: 'acct_1' },
        },
        refresh,
      },
    });

    expect(codexRuntime.provider).toBe('codex');
    if (codexRuntime.provider !== 'codex') throw new Error('expected codex');

    const first = await codexRuntime.credentials();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      accessToken: 'refreshed-access',
      refreshToken: 'refreshed-refresh',
      accountId: 'acct_1',
      expiresAt: futureExpiry,
    });

    const second = await codexRuntime.credentials();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(second.accessToken).toBe('refreshed-access');

    const grokRuntime = createFxModelRuntime({
      authentication: {
        mode: 'login',
        provider: 'grok',
        token: {
          accessToken: 'grok-access',
          expiresAt: futureExpiry,
          metadata: { accountId: 'user_grok' },
        },
      },
    });

    expect(grokRuntime.provider).toBe('grok');
    if (grokRuntime.provider !== 'grok') throw new Error('expected grok');
    expect(await grokRuntime.credentials()).toEqual({
      accessToken: 'grok-access',
      accountId: 'user_grok',
      expiresAt: futureExpiry,
    });
  });

  test('throws for unsupported login provider', () => {
    const authentication: HarnessV2ResolvedAuthentication = {
      mode: 'login',
      provider: 'unknown-provider',
      token: { accessToken: 'token' },
    };

    expect(() => createFxModelRuntime({ authentication })).toThrow(
      "fx harness: unsupported login provider 'unknown-provider'.",
    );
  });
});
