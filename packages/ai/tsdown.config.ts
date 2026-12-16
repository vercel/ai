import { defineConfig, mergeConfig } from 'tsdown';

import { tsdownBaseConfig } from '@vercel/ai-tsdown-config';

export default defineConfig(
  mergeConfig(tsdownBaseConfig, {
    // One graph keeps the public, internal, and test entrypoints on the same
    // type declarations, so types from `ai` and `ai/internal` stay compatible.
    entry: {
      index: 'src/index.ts',
      'internal/index': 'internal/index.ts',
      'test/index': 'test/index.ts',
    },
    deps: {
      neverBundle: [
        'react',
        'svelte',
        'vue',
        'chai',
        'chai/*',
        'vitest',
        'vitest/*',
        '@vitest/*',
        'vitest/dist/*',
        'vitest/dist/chunks/*',
        'vitest/dist/node/*',
        'vitest/dist/node/chunks/*',
      ],
    },
    // `zod/v4/mini` has no runtime or type-level side effects when unused;
    // marking it side-effect-free prevents `tsdown` from emitting a bare
    // `import "zod/v4/mini";` in the bundled declaration chunk.
    treeshake: {
      moduleSideEffects: id => (id === 'zod/v4/mini' ? false : undefined),
    },
    define: {
      __PACKAGE_VERSION__: JSON.stringify(
        (await import('./package.json', { with: { type: 'json' } })).default
          .version,
      ),
    },
  }),
);
