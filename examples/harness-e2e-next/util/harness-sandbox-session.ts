import type { HarnessV2 } from '@ai-sdk/harness';
import {
  createHarnessSandboxTemplate,
  type HarnessAgent,
  type HarnessAgentNonDurableCheckpoint,
  type HarnessAgentResumeSessionState,
  type HarnessAgentSandboxConfig,
} from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox as createSandbox,
  experimental_getSandbox as getSandbox,
  Experimental_SandboxNotFoundError,
  type Experimental_Sandbox as Sandbox,
} from 'ai';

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
}): Promise<Sandbox> {
  try {
    const sandbox = await getSandbox({
      provider: vercelSandbox,
      sandboxId,
      abortSignal,
    });
    await sandbox.resume({ abortSignal });
    return sandbox;
  } catch (error) {
    if (
      abortSignal?.aborted ||
      !Experimental_SandboxNotFoundError.isInstance(error)
    ) {
      throw error;
    }
    const { onSession: _onSession, ...templateSandboxConfig } =
      sandboxConfig ?? {};
    const template = await createHarnessSandboxTemplate({
      harnesses: [harness],
      sandboxConfig: templateSandboxConfig,
    });
    return createSandbox({
      provider: vercelSandbox,
      abortSignal,
      template,
      providerOptions: {
        vercel: {
          name: sandboxId,
          runtime: 'node24',
        },
      },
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
}): Promise<Sandbox> {
  const sandboxId = getHarnessSandboxId(sessionId);
  if (resumeFrom != null) {
    const sandbox = await getSandbox({
      provider: vercelSandbox,
      sandboxId,
    });
    await sandbox.resume();
    return sandbox;
  }

  return createSandbox({
    provider: vercelSandbox,
    ...(ports == null ? {} : { ports }),
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        name: sandboxId,
        runtime: 'node24',
      },
    },
  });
}
