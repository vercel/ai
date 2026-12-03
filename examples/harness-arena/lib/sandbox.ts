import type { HarnessSandboxTemplate } from '@ai-sdk/harness/agent';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';

export function createSandboxSession(options?: {
  template?: HarnessSandboxTemplate;
}) {
  return createVercelNetworkSandboxSession({
    ...(options?.template != null && { template: options.template }),
  });
}

export function getSandboxSession({ sandboxId }: { sandboxId: string }) {
  return resumeVercelNetworkSandboxSession({ sandboxId });
}
