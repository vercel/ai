import { defineConfig, mergeConfig } from 'tsdown';

import { tsdownBaseConfig } from '@vercel/ai-tsdown-config';

function getProviderUtilsRuntimeChunkName(
  moduleId: string,
): string | undefined {
  const id = moduleId.replace(/\\/g, '/');
  if (id.endsWith('.d.ts')) {
    return undefined;
  }

  const match = id.match(/\/packages\/provider-utils\/src\/(.+)\.ts$/);
  if (!match) {
    return undefined;
  }

  const rel = match[1];
  if (rel === 'index') {
    return undefined;
  }

  // Isolate JSON Schema conversion (`zod3ToJsonSchema`, `zod/v4/core`
  // `toJSONSchema`) from runtime validation (`validateTypes`, `parseJSON`,
  // `parseJsonEventStream`) and zero-Zod helpers (`asArray`, `tool`,
  // `generateId`, etc.).
  if (
    rel === 'schema' ||
    rel.startsWith('to-json-schema/') ||
    rel === 'add-additional-properties-to-json-schema' ||
    rel === 'json-binary-field-scanner' ||
    rel === 'response-handler'
  ) {
    return 'schema';
  }

  if (
    rel === 'schema-validation' ||
    rel === 'validate-types' ||
    rel === 'parse-json' ||
    rel === 'parse-json-event-stream' ||
    rel === 'parse-provider-options' ||
    rel === 'resolve-provider-options'
  ) {
    return 'validate';
  }

  return 'utils';
}

export default defineConfig(
  [
    {
      // Keep `dist/index.js` as a pure import/export barrel pointing to split
      // `schema` and `utils` chunks so bundlers (including Turbopack, Webpack,
      // esbuild, and Rolldown) can drop Zod when only non-schema helpers are used.
      inputOptions: {
        preserveEntrySignatures: 'allow-extension',
      },
      outputOptions: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              debugName: 'provider-utils-runtime-chunks',
              name: getProviderUtilsRuntimeChunkName,
              test: moduleId =>
                getProviderUtilsRuntimeChunkName(moduleId) !== undefined,
            },
          ],
        },
      },
      define: {
        __PACKAGE_VERSION__: JSON.stringify(
          (await import('./package.json', { with: { type: 'json' } })).default
            .version,
        ),
      },
    },
    {
      entry: ['src/experimental-decision/index.ts'],
      outDir: 'dist/experimental-decision',
    },
    {
      entry: ['src/experimental-evaluation/index.ts'],
      outDir: 'dist/experimental-evaluation',
    },
    {
      entry: ['src/experimental-extraction/index.ts'],
      outDir: 'dist/experimental-extraction',
    },
    {
      entry: ['src/test/index.ts'],
      outDir: 'dist/test',
      // Avoid bundling Chai and other test dependencies.
      deps: {
        neverBundle: [
          'chai',
          'vitest',
          'vitest/*',
          'msw',
          'msw/*',
          '@vitest/*',
          'vitest/dist/*',
          'vitest/dist/chunks/*',
          'vitest/dist/node/*',
          'vitest/dist/node/chunks/*',
        ],
      },
      define: {
        __PACKAGE_VERSION__: JSON.stringify(
          (await import('./package.json', { with: { type: 'json' } })).default
            .version,
        ),
      },
    },
  ].map(config => mergeConfig(tsdownBaseConfig, config)),
);
