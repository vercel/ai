'use client';

import { createGateway } from '@ai-sdk/gateway';

const PLACEHOLDER_API_KEY = 'gateway-proxy';

let initialized = false;

/*
 * Configures the browser harness adapters (`fx`, `pi`, `ai-sdk`) with a
 * placeholder API key and points all AI Gateway traffic at the same-origin
 * `/api/ai-gateway` proxy, which injects the real credential server-side so
 * no OIDC token or API key ever reaches the browser.
 */
export function ensureClientGatewayAuth(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const gatewayBaseUrl = `${window.location.origin}/api/ai-gateway`;
  const globalRecord = globalThis as unknown as {
    process?: { env?: Record<string, string | undefined> };
    AI_SDK_DEFAULT_PROVIDER?: unknown;
  };
  globalRecord.process ??= { env: {} };
  globalRecord.process.env ??= {};

  const envTargets: Array<Record<string, string | undefined>> = [
    globalRecord.process.env,
  ];
  if (typeof process !== 'undefined' && process.env != null) {
    envTargets.push(process.env as Record<string, string | undefined>);
  }
  for (const envTarget of envTargets) {
    envTarget['AI_GATEWAY_API_KEY'] = PLACEHOLDER_API_KEY;
    envTarget['AI_GATEWAY_BASE_URL'] = gatewayBaseUrl;
  }

  globalRecord.AI_SDK_DEFAULT_PROVIDER = createGateway({
    apiKey: PLACEHOLDER_API_KEY,
    baseURL: `${gatewayBaseUrl}/v4/ai`,
  });
}
