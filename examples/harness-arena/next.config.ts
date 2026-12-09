import { withDurableHarnessAgent } from '@ai-sdk/harness/next';
import type { NextConfig } from 'next';

const nextConfig = {
  agentRules: false,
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
} satisfies NextConfig;

export default withDurableHarnessAgent(nextConfig);
