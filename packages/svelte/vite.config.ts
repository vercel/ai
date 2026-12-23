import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],

  test: {
    projects: [
      {
        extends: './vite.config.ts',
        plugins: [
          svelteTesting({
            // autoCleanup injects a raw global-store path into setupFiles that
            // Vitest cannot resolve; import '@testing-library/svelte/vitest'
            // directly in vitest-setup-client.ts instead.
            autoCleanup: false,
          }),
        ],

        test: {
          name: 'client',
          environment: 'jsdom',
          clearMocks: true,
          include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
          exclude: ['src/lib/server/**'],
          setupFiles: ['./vitest-setup-client.ts'],
        },
      },
      {
        extends: './vite.config.ts',

        test: {
          name: 'server',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
        },
      },
    ],
  },
});
