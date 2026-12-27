import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['**/*.test.ts', '**/*.test.tsx'],
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
