import type {
  HarnessV1NetworkSandboxSession,
  HarnessV2,
} from '@ai-sdk/harness';
import {
  createHarnessSandboxTemplate,
  HarnessSandboxAuthenticationError,
  type HarnessAgent,
  type HarnessAgentNonDurableCheckpoint,
  type HarnessAgentResumeSessionState,
  type HarnessAgentSandboxConfig,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

export function getHarnessSandboxId(sessionId: string): string {
  return `ai-sdk-harness-session-${sessionId}`;
}

export async function getOrCreateHarnessSandboxSession({
  harness,
  sandboxConfig,
  sandboxId,
  abortSignal,
}: {
  harness: HarnessV2<any>;
  sandboxConfig?: HarnessAgentSandboxConfig;
  sandboxId: string;
  abortSignal?: AbortSignal;
}): Promise<HarnessV1NetworkSandboxSession> {
  try {
    return await resumeVercelNetworkSandboxSession({
      sandboxId,
      abortSignal,
    });
  } catch (error) {
    if (
      abortSignal?.aborted ||
      HarnessSandboxAuthenticationError.isInstance(error)
    ) {
      throw error;
    }
    const { onSession: _onSession, ...templateSandboxConfig } =
      sandboxConfig ?? {};
    const template = await createHarnessSandboxTemplate({
      harnesses: [harness],
      sandboxConfig: templateSandboxConfig,
    });
    return createVercelNetworkSandboxSession({
      sandboxId,
      runtime: 'node24',
      abortSignal,
      template,
    });
  }
}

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
    runtime: 'node24',
    ...(ports == null ? {} : { ports }),
    template: await agent.getSandboxTemplate(),
  });
}
