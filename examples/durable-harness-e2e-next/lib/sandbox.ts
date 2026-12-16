import type { HarnessSandboxTemplate } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
} from 'ai';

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
  return createSandbox({
    provider: vercelSandbox,
    ...(options?.template != null && { template: options.template }),
  });
}

/**
 * Reacquires the Vercel Sandbox of an existing agent session by its ID,
 * resuming it if it stopped.
 */
export async function getSandboxSession({
  sandboxId,
  abortSignal,
}: {
  sandboxId: string;
  abortSignal?: AbortSignal;
}) {
  const sandbox = await getSandbox({
    provider: vercelSandbox,
    sandboxId,
    abortSignal,
  });
  await sandbox.resume({ abortSignal });
  return sandbox;
}
