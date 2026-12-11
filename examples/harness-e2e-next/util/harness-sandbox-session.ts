import type {
  HarnessAgent,
  HarnessAgentContinueTurnState,
  HarnessAgentResumeSessionState,
} from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  type Experimental_Sandbox as Sandbox,
} from 'ai';

const DEFAULT_BRIDGE_PORT = 4319;

export async function acquireHarnessSandboxSession({
  agent,
  sessionId,
  resumeFrom,
  continueFrom,
  ports,
}: {
  agent: Pick<HarnessAgent, 'getSandboxTemplate'>;
  sessionId: string;
  resumeFrom?: HarnessAgentResumeSessionState;
  continueFrom?: HarnessAgentContinueTurnState;
  ports?: number[];
}): Promise<Sandbox> {
  const sandboxId = `ai-sdk-harness-session-${sessionId}`;
  if (resumeFrom != null || continueFrom != null) {
    const sandbox = await experimental_getSandbox({
      provider: vercelSandbox,
      sandboxId,
    });
    await sandbox.resume();
    return sandbox;
  }

  const exposedPorts = Array.from(
    new Set([DEFAULT_BRIDGE_PORT, ...(ports ?? [])]),
  );

  return experimental_createSandbox({
    provider: vercelSandbox,
    ports: exposedPorts,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        name: sandboxId,
        runtime: 'node24',
      },
    },
  });
}
