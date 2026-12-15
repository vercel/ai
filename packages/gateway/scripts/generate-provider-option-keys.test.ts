import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { gatewayModelDefinitions } from '../src/gateway-model-catalog';
import { generateProviderOptionKeys } from './generate-provider-option-keys';

it('keeps typed option keys in sync with the resolved catalog', () => {
  const path = resolve(
    import.meta.dirname,
    '../src/gateway-provider-option-keys.ts',
  );
  const expected = execFileSync('oxfmt', ['--stdin-filepath', path], {
    input: generateProviderOptionKeys(gatewayModelDefinitions),
    encoding: 'utf-8',
  });

  expect(
    readFileSync(path, 'utf-8'),
    'Run pnpm generate-model-settings --offline in packages/gateway',
  ).toBe(expected);
});
