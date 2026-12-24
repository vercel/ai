import { defineConfig, mergeConfig } from 'tsdown';

import { tsdownBaseConfig } from '@vercel/ai-tsdown-config';

export default defineConfig(
  mergeConfig(tsdownBaseConfig, {
    // Turbopack can skip the unused catalog only when the package entry
    // contains just imports and exports. Split out both runtime modules.
    entry: [
      'src/index.ts',
      'src/gateway-provider.ts',
      'src/gateway-realtime-auth.ts',
      'src/gateway-model-catalog.ts',
      'src/gateway-webhook.ts',
    ],
    define: {
      __PACKAGE_VERSION__: JSON.stringify(
        (await import('./package.json', { with: { type: 'json' } })).default
          .version,
      ),
    },
  }),
);
