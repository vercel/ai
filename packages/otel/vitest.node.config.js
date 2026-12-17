import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { coreSourceAliases } from '../ai/vitest.config.js';

export default defineConfig({
  define: {
    __PACKAGE_VERSION__: JSON.stringify('0.0.0-test'),
  },

  // Alias ai and @ai-sdk/core to source so __PACKAGE_VERSION__ applies to user-agent spans.
  resolve: {
    alias: {
      'ai/test': path.resolve(import.meta.dirname, '../ai/test/index.ts'),
      ai: path.resolve(import.meta.dirname, '../ai/src/index.ts'),
      ...coreSourceAliases,
    },
  },
  test: {
    environment: 'node',
    include: ['**/*.test.ts{,x}'],
    exclude: ['**/node_modules/**'],
  },
});
