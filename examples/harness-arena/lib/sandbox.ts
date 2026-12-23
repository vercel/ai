import {
  HarnessSandboxAuthenticationError,
  type HarnessAgentSandboxSessionResolver,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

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
