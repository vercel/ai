import type { HarnessV1NetworkSandboxSession } from '@ai-sdk/harness';
import {
  HarnessSandboxAuthenticationError,
  type HarnessAgentSandboxSessionResolver,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

export function createExampleSandbox(options?: {
  sandboxId?: string;
  timeout?: number;
}): {
  sandboxId: string;
  getSandboxSession: HarnessAgentSandboxSessionResolver;
  destroy: () => Promise<void>;
} {
  const defaultSandboxId =
    options?.sandboxId ?? `ai-functions-${crypto.randomUUID()}`;
  const timeout = options?.timeout ?? 10 * 60 * 1000;
  let activeSandboxSession: HarnessV1NetworkSandboxSession | undefined;

  const getSandboxSession: HarnessAgentSandboxSessionResolver = async ({
    sandboxId,
    abortSignal,
    getSandboxTemplate,
  }) => {
    try {
      const session = await resumeVercelNetworkSandboxSession({
        sandboxId,
        abortSignal,
      });
      activeSandboxSession = session;
      return session;
    } catch (error) {
      if (
        abortSignal.aborted ||
        HarnessSandboxAuthenticationError.isInstance(error)
      ) {
        throw error;
      }
      const session = await createVercelNetworkSandboxSession({
        sandboxId,
        abortSignal,
        timeout,
        template: await getSandboxTemplate(),
      });
      activeSandboxSession = session;
      return session;
    }
  };

  return {
    sandboxId: defaultSandboxId,
    getSandboxSession,
    destroy: async () => {
      const session = activeSandboxSession;
      activeSandboxSession = undefined;
      await session?.destroy();
    },
  };
}
