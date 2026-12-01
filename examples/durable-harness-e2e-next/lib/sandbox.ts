import type { HarnessSandboxTemplate } from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

/**
 * Creates a new Vercel Sandbox for a new agent session, reusing the optional
 * pre-bootstrapped template snapshot when provided.
 */
export function createSandboxSession(options?: {
  /**
   * Optional sandbox template returned by `agent.getSandboxTemplate()`.
   */
  template?: HarnessSandboxTemplate;
}) {
  return createVercelNetworkSandboxSession({
    ...(options?.template != null && { template: options.template }),
  });
}

/**
 * Reacquires the Vercel Sandbox of an existing agent session by its ID,
 * resuming it if it stopped.
 */
export function getSandboxSession({ sandboxId }: { sandboxId: string }) {
  return resumeVercelNetworkSandboxSession({ sandboxId });
}
