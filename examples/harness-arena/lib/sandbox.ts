import type { HarnessV2 } from '@ai-sdk/harness';
import {
  createHarnessSandboxTemplate,
  type HarnessAgentSandboxConfig,
  type HarnessSandboxTemplate,
} from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

export function createGetSandboxSession(options: {
  harness: HarnessV2;
  sandboxConfig?: Pick<
    HarnessAgentSandboxConfig,
    'workDir' | 'bootstrapHash' | 'onBootstrap'
  >;
}) {
  let templatePromise: Promise<HarnessSandboxTemplate | undefined> | undefined;

  return async ({
    sandboxId,
    abortSignal,
  }: {
    sandboxId: string;
    abortSignal: AbortSignal;
  }) => {
    try {
      return await resumeVercelNetworkSandboxSession({
        sandboxId,
        abortSignal,
      });
    } catch (error) {
      if (abortSignal.aborted) {
        throw error;
      }
      templatePromise ??= createHarnessSandboxTemplate({
        harnesses: [options.harness],
        ...(options.sandboxConfig != null && {
          sandboxConfig: options.sandboxConfig,
        }),
      });
      const template = await templatePromise;
      return createVercelNetworkSandboxSession({
        sandboxId,
        abortSignal,
        ...(template != null && { template }),
      });
    }
  };
}
