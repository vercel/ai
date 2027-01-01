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
      // Same build graph so the fallbacks share the registered singleton.
      'src/internal/index.ts',
      // One chunk per model type so bundlers can drop the unused ones.
      'src/internal/language.ts',
      'src/internal/embedding.ts',
      'src/internal/image.ts',
      'src/internal/video.ts',
      'src/internal/reranking.ts',
      'src/internal/decision.ts',
      'src/internal/extraction.ts',
      'src/internal/speech.ts',
      'src/internal/transcription.ts',
      'src/internal/batch.ts',
    ],
    define: {
      __PACKAGE_VERSION__: JSON.stringify(
        (await import('./package.json', { with: { type: 'json' } })).default
          .version,
      ),
    },
  }),
);
