import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Log,
  type HarnessV2LogAdapterEvent,
  type HarnessV2ResolvedAuthentication,
} from '@ai-sdk/harness';
import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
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
            {
              "transformations": [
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
            },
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
      match: transformations[0][0].transformations[0].match,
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

  test('routes AI Gateway through its OpenAI-compatible API', async () => {
    const { provider, transformations } = await prepare({
      authentication: {
        mode: 'ai-gateway',
        baseUrl: 'https://ai-gateway.vercel.sh',
        oidcToken: 'oidc-token',
      },
    });

    expect({ provider, transformations }).toMatchInlineSnapshot(`
      {
        "provider": {
          "baseUrl": "https://ai-gateway.vercel.sh/v1",
          "environment": {
            "CODEX_API_KEY": "aisdkhc_<random>",
          },
          "gateway": true,
        },
        "transformations": [
          [
            {
              "transformations": [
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
                    "host": "ai-gateway.vercel.sh",
                    "path": {
                      "startsWith": "/v1",
                    },
                  },
                  "transform": {
                    "headers": {
                      "Authorization": "Bearer oidc-token",
                    },
                  },
                },
              ],
            },
          ],
        ],
      }
    `);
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
        sandboxSession: {
          addRequestTransformations: vi.fn(async () => {
            throw new UnsupportedFunctionalityError({
              functionality: 'sandbox request transformations',
            });
          }),
        } as never,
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

  test('rethrows InvalidArgumentError from addRequestTransformations without wrapping', async () => {
    const policyConflict = new InvalidArgumentError({
      argument: 'transformations',
      message: 'conflicting network policy',
    });

    await expect(
      prepareCodexSandboxAuth({
        sandboxSession: {
          addRequestTransformations: vi.fn(async () => {
            throw policyConflict;
          }),
        } as never,
        log: createLog(),
        authentication: {
          mode: 'direct',
          provider: 'openai',
          apiKey: 'sk-test',
          env: {},
        },
      }),
    ).rejects.toBe(policyConflict);
  });
});
