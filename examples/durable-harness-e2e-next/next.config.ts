import { withDurableHarnessAgent } from '@ai-sdk/harness/next';
import type { NextConfig } from 'next';

const nextConfig = {
  agentRules: false,
  // CI runs next typegen and tsc in a separate type-check task.
  typescript: {
    ignoreBuildErrors: Boolean(process.env.CI),
  },
  // Turbo excludes .next/cache from the build outputs restored in CI.
  experimental: {
    turbopackFileSystemCacheForBuild: !process.env.CI,
    turbopackDetectGlobalVirtualStore: true,
  },
  /*
   * Kept as runtime node_modules: the Worlds must be one module instance per
   * process, Pi's model layer imports Node built-ins through variable
   * specifiers that a bundler cannot resolve, and libfx loads fx's native
   * engine at runtime.
   */
  serverExternalPackages: [
    '@workflow/world-local',
    '@workflow/world-vercel',
    '@vercel/sandbox',
    '@earendil-works/pi-ai',
    '@earendil-works/pi-agent-core',
    '@earendil-works/pi-coding-agent',
    '@opencode/client',
    '@opencode/core',
    '@opencode/plugin',
    '@opencode/schema',
    '@opencode/server',
    '@opencode/util',
    'libfx',
  ],
} satisfies NextConfig;

export default withDurableHarnessAgent(nextConfig);
