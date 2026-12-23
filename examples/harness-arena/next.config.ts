import { withDurableHarnessAgent } from '@ai-sdk/harness/next';
import type { NextConfig } from 'next';

const nextConfig = {
  agentRules: false,
  experimental: {
    turbopackDetectGlobalVirtualStore: true,
  },
  serverExternalPackages: [
    '@opentelemetry/api',
    '@vercel/agent-runs',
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
  turbopack: {
    ignoreIssue: [
      /*
       * `@ai-sdk/harness-claude-code` includes an opt-in local host
       * credential store that resolves `CLAUDE_CONFIG_DIR` for local usage.
       * This app does not opt into that store, so ignore Turbopack's dynamic
       * filesystem tracing warning for this adapter.
       */
      {
        path: /packages\/harness-claude-code\/dist\/index\.js$/,
        title: 'Dynamic filesystem access causes tracing of the whole project',
      },
    ],
  },
} satisfies NextConfig;

export default withDurableHarnessAgent(nextConfig);
