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

/**
 * Reacquires the Vercel Sandbox of an existing agent session by its ID,
 * resuming it if it stopped, or lazily creates one on first access (reusing
 * the optional pre-bootstrapped template snapshot when provided).
 */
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

/**
 * Returns a `getSandboxSession` callback that lazily creates sandboxes from a
 * pre-bootstrapped template derived from the given harness and sandbox config.
 */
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
