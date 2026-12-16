import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';
import { harnessStateDirectoryPath } from '../../../utils/harness-state-directory-path';
import { resolveSandboxHomeDir } from '../../../utils/sandbox-home-dir';
import type { HarnessV2Bootstrap } from '../../../v2/harness-v2-bootstrap';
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
   * Sandbox to prepare.
   */
  sandbox: Sandbox;

  /**
   * Adapter's bootstrap recipe, if it has one.
   */
  bootstrap?: HarnessV2Bootstrap;

  /**
   * Aborts the recipe.
   */
  abortSignal: AbortSignal;
}): Promise<void> {
  const { sandbox, bootstrap: recipe, abortSignal } = options;
  if (recipe == null) {
    return;
  }

  await applyBootstrapRecipe({
    workspace: sandbox.workspace,
    recipe,
    identity: await hashHarnessBootstrap(recipe),
    stateDirectory: harnessStateDirectoryPath({
      sandboxHomeDir: await resolveSandboxHomeDir({
        sandbox: sandbox.workspace,
        abortSignal,
      }),
    }),
    abortSignal,
  });
}
