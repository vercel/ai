import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // `ws` (used by the harness bridge transport) does a guarded
  // `require('bufferutil')` for an optional native addon; Next's bundler stubs
  // the require, breaking frame masking. Tell `ws` to skip it entirely.
  env: {
    WS_NO_BUFFER_UTIL: '1',
  },
  // type checking runs separately
  typescript: {
    ignoreBuildErrors: true,
  },
  // Turbo excludes .next/cache from the build outputs restored in CI.
  experimental: {
    turbopackFileSystemCacheForBuild: !process.env.CI,
    turbopackDetectGlobalVirtualStore: true,
  },
  transpilePackages: ['pi-mcp-adapter'],
  outputFileTracingIncludes: {
    '/**': [
      './agent/harness/acp-codex/bridge/package.json',
      './agent/harness/acp-codex/bridge/pnpm-lock.yaml',
    ],
  },
  serverExternalPackages: [
    'libfx',
    '@cline/agents',
    '@cline/core',
    '@earendil-works/pi-ai',
    '@earendil-works/pi-agent-core',
    '@earendil-works/pi-coding-agent',
    '@opencode/client',
    '@opencode/core',
    '@opencode/plugin',
    '@opencode/schema',
    '@opencode/server',
    '@opencode/util',
    '@vercel/oidc',
    '@vercel/sandbox',
  ],
};

export default nextConfig;
