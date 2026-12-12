import type { HarnessAgentAuthentication } from '@ai-sdk/harness/agent';

/**
 * Returns the `HarnessAgent` `auth` setting for local example scripts,
 * honoring `HARNESS_FORCE_AUTH` (`'ai-gateway'`, `'direct'`, or `'login'`).
 * When `HARNESS_FORCE_AUTH` is `'login'`, opts in to reading local host user
 * credentials since example scripts run locally.
 */
export function getHarnessAgentAuth(): HarnessAgentAuthentication | undefined {
  const forceAuth = process.env.HARNESS_FORCE_AUTH;

  if (forceAuth === 'login') {
    return {
      mode: 'login',
      readHostUserCredentials: true,
    };
  }

  if (forceAuth === 'ai-gateway' || forceAuth === 'direct') {
    return forceAuth;
  }

  return undefined;
}
