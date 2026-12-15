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

it.each([
  { types: ['evaluation'] },
  { types: ['decision'] },
  { types: ['evaluation', 'decision'] },
  { types: ['decision', 'evaluation'] },
])(
  'writes decision catalog definitions for upstream types $types',
  async ({ types }) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: types.map(type => ({ id: `provider/${type}`, type })),
        }),
      }),
    );

    await import('./generate-model-settings');
    await vi.waitFor(() => expect(execFileSync).toHaveBeenCalledOnce());

    expect(fs.writeFileSync).toHaveBeenCalledTimes(2);
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.stringContaining('gateway-model-catalog.ts'),
      expect.stringContaining(
        [
          '  decision: {',
          ...types
            .sort()
            .map(
              type =>
                `    ${JSON.stringify(`provider/${type}`)}: {"providers":[]},`,
            ),
          '  },',
        ].join('\n'),
      ),
      'utf-8',
    );
  },
);

it('writes extraction catalog definitions for upstream extraction models', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ id: 'provider/extract', type: 'extraction' }],
      }),
    }),
  );

  await import('./generate-model-settings');
  await vi.waitFor(() => expect(execFileSync).toHaveBeenCalledOnce());

  expect(fs.writeFileSync).toHaveBeenCalledTimes(2);
  expect(fs.writeFileSync).toHaveBeenCalledWith(
    expect.stringContaining('gateway-provider-option-keys.ts'),
    expect.stringContaining('"provider/extract": { "gateway":'),
    'utf-8',
  );
  expect(fs.writeFileSync).toHaveBeenCalledWith(
    expect.stringContaining('gateway-model-catalog.ts'),
    expect.stringContaining(
      [
        '  extraction: {',
        '    "provider/extract": {"providers":[]},',
        '  },',
      ].join('\n'),
    ),
    'utf-8',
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
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ id: 'scaledown/extract-1', type: 'extraction' }],
      }),
    }),
  );

  await import('./generate-model-settings');
  await vi.waitFor(() => expect(execFileSync).toHaveBeenCalledOnce());

  const writtenContent = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string;
  expect(writtenContent).toContain('// header');
  expect(writtenContent).toContain('export const gatewayModelCatalog = {};');
  // Existing spec for scaledown/extract-1 is preserved rather than reset.
  expect(writtenContent).toContain(
    '"scaledown/extract-1": {"providers":["scaledown"]}',
  );
});
