import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export function createVitestConfig(environment) {
  return defineConfig({
    resolve: {
      alias: [
        {
          find: /^@ai-sdk\/core\/internal$/,
          replacement: fileURLToPath(
            new URL('../core/internal/index.ts', import.meta.url),
          ),
        },
        {
          find: /^@ai-sdk\/core\/test$/,
          replacement: fileURLToPath(
            new URL('../core/test/index.ts', import.meta.url),
          ),
        },
        {
          find: /^@ai-sdk\/core$/,
          replacement: fileURLToPath(
            new URL('../core/src/index.ts', import.meta.url),
          ),
        },
      ],
    },
    test: {
      environment,
      include: ['**/*.test.ts{,x}'],
      exclude: [
        '**/*.ui.test.ts{,x}',
        '**/*.e2e.test.ts{,x}',
        '**/node_modules/**',
      ],
      typecheck: {
        enabled: true,
      },
    },
  });
}
