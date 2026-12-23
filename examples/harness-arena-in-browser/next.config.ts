import type { NextConfig } from 'next';

const nextConfig = {
  agentRules: false,
  experimental: {
    turbopackDetectGlobalVirtualStore: true,
  },
  turbopack: {
    resolveAlias: {
      'node:path': { browser: 'path-browserify' },
      path: { browser: 'path-browserify' },
      'node:fs': { browser: './lib/shims/empty.ts' },
      'node:fs/promises': { browser: './lib/shims/empty.ts' },
      fs: { browser: './lib/shims/empty.ts' },
      'node:child_process': { browser: './lib/shims/empty.ts' },
      'node:os': { browser: './lib/shims/empty.ts' },
      'node:crypto': { browser: './lib/shims/crypto.ts' },
      crypto: { browser: './lib/shims/crypto.ts' },
      'node:timers/promises': { browser: './lib/shims/timers.ts' },
    },
  },
} satisfies NextConfig;

export default nextConfig;
