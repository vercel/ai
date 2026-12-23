import {
  HarnessSandboxAuthenticationError,
  type HarnessAgentSandboxSessionResolver,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

/**
 * Reacquires the Vercel Sandbox of an existing agent session by its ID,
 * resuming it if it stopped, or lazily creates one on first access (reusing
 * the pre-bootstrapped template snapshot when provided).
 */
export const getSandboxSession: HarnessAgentSandboxSessionResolver = async ({
  sandboxId,
  abortSignal,
  getSandboxTemplate,
}) => {
  try {
    return await resumeVercelNetworkSandboxSession({
      sandboxId,
      abortSignal,
    });
  } catch (error) {
    if (
      abortSignal.aborted ||
      HarnessSandboxAuthenticationError.isInstance(error)
    ) {
      throw error;
    }
    return createVercelNetworkSandboxSession({
      sandboxId,
      abortSignal,
      template: await getSandboxTemplate(),
    });
  }
};
