import type { HarnessV1NetworkSandboxSession } from '@ai-sdk/harness';
import {
  HarnessSandboxAuthenticationError,
  type HarnessAgentSandboxSessionResolver,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

const activeSandboxes = new Map<string, HarnessV1NetworkSandboxSession>();

export const getOrCreateTUISandboxSession: HarnessAgentSandboxSessionResolver =
  async ({ sandboxId, abortSignal, getSandboxTemplate }) => {
    let session: HarnessV1NetworkSandboxSession;
    try {
      session = await resumeVercelNetworkSandboxSession({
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
      session = await createVercelNetworkSandboxSession({
        sandboxId,
        abortSignal,
        template: await getSandboxTemplate(),
      });
    }

    activeSandboxes.set(sandboxId, session);
    return session;
  };

export async function destroyTUISandboxSession(options: {
  sandboxId: string;
}): Promise<void> {
  const session = activeSandboxes.get(options.sandboxId);
  if (session == null) {
    return;
  }
  activeSandboxes.delete(options.sandboxId);
  await session.destroy();
}
