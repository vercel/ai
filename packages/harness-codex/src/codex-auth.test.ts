import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Log,
  type HarnessV2LogAdapterEvent,
  type HarnessV2ResolvedAuthentication,
} from '@ai-sdk/harness';
import { describe, expect, test, vi } from 'vitest';
import { prepareCodexSandboxAuth } from './codex-auth';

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
}) {
  const addRequestTransformations = vi.fn(async () => {});
  const provider = await prepareCodexSandboxAuth({
    sandboxSession: { addRequestTransformations } as never,
    log: options.log ?? createLog(),
    authentication: options.authentication,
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
