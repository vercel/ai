import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: {
    turbopackDetectGlobalVirtualStore: true,
  },
};

export default nextConfig;
