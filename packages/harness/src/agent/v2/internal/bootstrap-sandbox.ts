import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { harnessStateDirectoryPath } from '../../../utils/harness-state-directory-path';
import { resolveSandboxHomeDir } from '../../../utils/sandbox-home-dir';
import type { HarnessV2Bootstrap } from '../../../v2/harness-v2-bootstrap';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import {
  applyBootstrapRecipe,
  hashHarnessBootstrap,
} from '../../internal/bootstrap-recipe';

/**
 * Applies the adapter's bootstrap recipe to the sandbox. The recipe writes a
 * marker on success, so a sandbox that already ran it is only read, and a
 * failed recipe runs again on the next attempt.
 */
export async function bootstrapSandbox(options: {
  /**
   * Sandbox session to prepare.
   */
  sandboxSession: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Returns the adapter's bootstrap recipe, if it has one.
   */
  getBootstrap?: (options: {
    abortSignal: AbortSignal;
  }) => PromiseLike<HarnessV2Bootstrap> | undefined;

  /**
   * Aborts the recipe.
   */
  abortSignal: AbortSignal;
}): Promise<void> {
  const { sandboxSession, getBootstrap, abortSignal } = options;
  const recipe = await getBootstrap?.({ abortSignal });
  if (recipe == null) {
    return;
  }

  await applyBootstrapRecipe({
    session: sandboxSession,
    recipe,
    identity: await hashHarnessBootstrap(recipe),
    stateDirectory: harnessStateDirectoryPath({
      sandboxHomeDir: await resolveSandboxHomeDir({
        sandbox: sandboxSession,
        abortSignal,
      }),
    }),
    abortSignal,
  });
}
