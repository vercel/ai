import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';
import { delegateWorkspaceOperations } from './sandbox-operations';

/**
 * Wraps a `Sandbox` so that `setup` runs lazily before the first workspace
 * operation. Concurrent first operations share one `setup` execution, and if
 * `setup` fails a subsequent operation may retry it.
 */
export function deferSandboxSetup({
  sandbox,
  setup,
}: {
  readonly sandbox: Sandbox;
  readonly setup: () => Promise<void>;
}): Sandbox {
  let setupCompleted: Promise<void> | undefined;
  const ensureSetup = () =>
    (setupCompleted ??= setup().catch(error => {
      setupCompleted = undefined;
      throw error;
    }));

  const workspace = delegateWorkspaceOperations(async () => {
    await ensureSetup();
    return sandbox.workspace;
  });

  return {
    get id() {
      return sandbox.id;
    },
    workspace,
    getStatus: options => sandbox.getStatus(options),
    stop: options => sandbox.stop(options),
    resume: options => sandbox.resume(options),
    delete: options => sandbox.delete(options),
    getPortEndpoint: options => sandbox.getPortEndpoint(options),
    setNetworkPolicy: options => sandbox.setNetworkPolicy(options),
    addRequestTransformations: options =>
      sandbox.addRequestTransformations(options),
  };
}
