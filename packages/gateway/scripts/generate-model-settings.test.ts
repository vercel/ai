import { execFileSync } from 'child_process';
import * as fs from 'fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('fs', () => ({
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
}));
vi.mock('child_process', () => ({ execFileSync: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Stubs the models list and the per-model endpoints route. Models missing
 * from `endpoints` answer the endpoints route with a 404.
 */
function stubApi({
  models,
  endpoints = {},
}: {
  models: Array<{ id: string; type: string; tags?: string[] }>;
  endpoints?: Record<string, string[]>;
}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === 'https://ai-gateway.vercel.sh/v1/models') {
        return { ok: true, status: 200, json: async () => ({ data: models }) };
      }
      const id = url.match(/\/v1\/models\/(.+)\/endpoints$/)?.[1];
      const providers = id != null ? endpoints[id] : undefined;
      if (providers == null) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            endpoints: providers.map(provider_name => ({ provider_name })),
          },
        }),
      };
    }),
  );
}

async function runGenerator(): Promise<string> {
  await import('./generate-model-settings');
  await vi.waitFor(() => expect(execFileSync).toHaveBeenCalledOnce());
  expect(fs.writeFileSync).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining('gateway-model-catalog.ts'),
    expect.any(String),
    'utf-8',
  );
  return vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
}

it.each([
  { types: ['evaluation'] },
  { types: ['decision'] },
  { types: ['evaluation', 'decision'] },
  { types: ['decision', 'evaluation'] },
])(
  'writes decision catalog definitions for upstream types $types',
  async ({ types }) => {
    stubApi({
      models: types.map(type => ({ id: `provider/${type}`, type })),
      endpoints: Object.fromEntries(
        types.map(type => [`provider/${type}`, ['provider']]),
      ),
    });

    expect(await runGenerator()).toContain(
      [
        '  decision: {',
        ...types
          .sort()
          .map(
            type =>
              `    ${JSON.stringify(`provider/${type}`)}: {"providers":["provider"]},`,
          ),
        '  },',
      ].join('\n'),
    );
  },
);

it('fills new rows from the providers listed by the endpoints route', async () => {
  stubApi({
    models: [
      { id: 'anthropic/claude-new', type: 'language', tags: ['reasoning'] },
      { id: 'creator/chat', type: 'language', tags: ['tool-use'] },
      { id: 'provider/extract', type: 'extraction' },
    ],
    endpoints: {
      'anthropic/claude-new': ['bedrock', 'vertexAnthropic', 'anthropic'],
      'creator/chat': ['deepinfra', 'bedrock', 'deepinfra'],
      'provider/extract': ['provider'],
    },
  });

  const written = await runGenerator();

  expect(written).toContain(
    '"anthropic/claude-new": {"providers":["anthropic","bedrock","vertex"],"reasoning":true,"bedrockAnthropic":true,"vertexAnthropic":true},',
  );
  expect(written).toContain(
    '"creator/chat": {"providers":["bedrock","deepinfra"],"reasoning":false},',
  );
  expect(written).toContain(
    [
      '  extraction: {',
      '    "provider/extract": {"providers":["provider"]},',
      '  },',
    ].join('\n'),
  );
});

it('leaves out new models whose endpoints are not listed', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  stubApi({
    models: [
      { id: 'creator/chat', type: 'language' },
      { id: 'creator/chat-batch', type: 'language' },
    ],
    endpoints: { 'creator/chat': ['creator'] },
  });

  const written = await runGenerator();

  expect(written).toContain('"creator/chat":');
  expect(written).not.toContain('"creator/chat-batch"');
  expect(log).toHaveBeenCalledWith(
    expect.stringMatching(/^::warning::.*creator\/chat-batch/),
  );
});

it('preserves surrounding catalog code and existing model specs between markers', async () => {
  const existing = [
    '// header',
    '// BEGIN GENERATED GATEWAY MODEL DEFINITIONS',
    'export const gatewayModelDefinitions = { language: {} } as const;',
    '// END GENERATED GATEWAY MODEL DEFINITIONS',
    'export const gatewayModelCatalog = {};',
  ].join('\n');
  vi.mocked(fs.readFileSync).mockReturnValueOnce(existing);
  const { gatewayModelDefinitions } =
    await import('../src/gateway-model-catalog');
  const [id, row] = Object.entries(gatewayModelDefinitions.language)[0];
  stubApi({ models: [{ id, type: 'language' }] });

  const writtenContent = await runGenerator();
  expect(writtenContent).toContain('// header');
  expect(writtenContent).toContain('export const gatewayModelCatalog = {};');
  // The existing row is preserved without fetching its endpoints.
  expect(writtenContent).toContain(
    `${JSON.stringify(id)}: ${JSON.stringify(row)}`,
  );
  expect(fetch).toHaveBeenCalledOnce();
});
