import type { HarnessV1NetworkSandboxSession } from '@ai-sdk/harness';
import {
  HarnessSandboxAuthenticationError,
  type HarnessAgent,
  type HarnessAgentNonDurableCheckpoint,
  type HarnessAgentResumeSessionState,
  type HarnessAgentSandboxSessionResolver,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

export function getHarnessSandboxId(sessionId: string): string {
  return `ai-sdk-harness-session-${sessionId}`;
}

export const getOrCreateHarnessSandboxSession: HarnessAgentSandboxSessionResolver =
  async ({ sandboxId, abortSignal, getSandboxTemplate }) => {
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

export async function acquireHarnessSandboxSession({
  agent,
  sessionId,
  resumeFrom,
  ports,
}: {
  agent: Pick<HarnessAgent<any, any, any, any, any>, 'getSandboxTemplate'>;
  sessionId: string;
  resumeFrom?:
    | HarnessAgentResumeSessionState
    | HarnessAgentNonDurableCheckpoint;
  ports?: number[];
}): Promise<HarnessV1NetworkSandboxSession> {
  const sandboxId = getHarnessSandboxId(sessionId);
  if (resumeFrom != null) {
    return resumeVercelNetworkSandboxSession({ sandboxId });
  }

  return createVercelNetworkSandboxSession({
    sandboxId,
    ...(ports == null ? {} : { ports }),
    template: await agent.getSandboxTemplate(),
  });
}
