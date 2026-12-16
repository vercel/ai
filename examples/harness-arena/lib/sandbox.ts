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

export async function getSandboxSession({
  sandboxId,
  abortSignal,
  template,
}: {
  sandboxId: string;
  abortSignal?: AbortSignal;
  template?:
    | HarnessSandboxTemplate
    | Promise<HarnessSandboxTemplate | undefined>;
}) {
  try {
    return await resumeVercelNetworkSandboxSession({
      sandboxId,
      abortSignal,
    });
  } catch (error) {
    if (abortSignal?.aborted) {
      throw error;
    }
    const resolvedTemplate = await template;
    return createVercelNetworkSandboxSession({
      sandboxId,
      abortSignal,
      ...(resolvedTemplate != null && { template: resolvedTemplate }),
    });
  }
}

export function createGetSandboxSession(options: {
  harness: HarnessV2;
  sandboxConfig?: Pick<
    HarnessAgentSandboxConfig,
    'workDir' | 'bootstrapHash' | 'onBootstrap'
  >;
}) {
  let templatePromise: Promise<HarnessSandboxTemplate | undefined> | undefined;
  return ({
    sandboxId,
    abortSignal,
  }: {
    sandboxId: string;
    abortSignal: AbortSignal;
  }) => {
    templatePromise ??= createHarnessSandboxTemplate({
      harnesses: [options.harness],
      ...(options.sandboxConfig != null && {
        sandboxConfig: options.sandboxConfig,
      }),
    });
    return getSandboxSession({
      sandboxId,
      abortSignal,
      template: templatePromise,
    });
  };
}
