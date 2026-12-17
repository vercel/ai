import { defineConfig, mergeConfig } from 'tsdown';

import { tsdownBaseConfig } from '@vercel/ai-tsdown-config';

export default defineConfig(
  mergeConfig(tsdownBaseConfig, {
    // One graph keeps the public, internal, test, and experimental entrypoints
    // on the same runtime modules and canonical type declarations.
    entry: {
      index: 'src/index.ts',
      'internal/index': 'src/internal/index.ts',
      'test/index': 'src/test/index.ts',
      'experimental-decision/index': 'src/experimental-decision/index.ts',
      'experimental-evaluation/index': 'src/experimental-evaluation/index.ts',
      'experimental-extraction/index': 'src/experimental-extraction/index.ts',
    },
    deps: {
      // Avoid bundling Chai and other test dependencies in the test entrypoint.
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
  }),
);
