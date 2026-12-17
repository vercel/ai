import path from 'node:path';
import { defineConfig } from 'vitest/config';

const coreDir = path.resolve(import.meta.dirname, '../core');

export const coreSourceAliases = {
  '@ai-sdk/core/internal': path.join(coreDir, 'internal/index.ts'),
  '@ai-sdk/core/test': path.join(coreDir, 'test/index.ts'),
  '@ai-sdk/core': path.join(coreDir, 'src/index.ts'),
};

export function createVitestConfig(environment) {
  return defineConfig({
    resolve: { alias: coreSourceAliases },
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
