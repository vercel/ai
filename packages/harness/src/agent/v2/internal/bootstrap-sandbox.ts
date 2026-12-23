import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { harnessStateDirectoryPath } from '../../../utils/harness-state-directory-path';
import {
  getRootSandboxSession,
  resolveSandboxHomeDir,
} from '../../../utils/sandbox-home-dir';
import type { HarnessV2Bootstrap } from '../../../v2/harness-v2-bootstrap';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import {
  applyBootstrapRecipe,
  hashHarnessBootstrap,
} from '../../internal/bootstrap-recipe';

const bootstrappedBySession = new WeakMap<SandboxSession, Set<string>>();

/**
 * Applies the adapter's bootstrap recipe to the sandbox. The recipe writes a
 * marker on success, so a sandbox that already ran it is only read, and a
 * failed recipe runs again on the next attempt. Once verified or applied for a
 * `SandboxSession` object, subsequent calls for the same session and recipe
 * identity return without issuing sandbox commands.
 */
export async function bootstrapSandbox(options: {
  /**
   * Sandbox session to prepare.
   */
  sandboxSession: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Adapter's bootstrap recipe, if it has one.
   */
  bootstrap?: HarnessV2Bootstrap;

  /**
   * Aborts the recipe.
   */
  abortSignal: AbortSignal;
}): Promise<void> {
  const { sandboxSession, bootstrap: recipe, abortSignal } = options;
  if (recipe == null) {
    return;
  }

  const identity = await hashHarnessBootstrap(recipe);
  const cacheKey = getRootSandboxSession(sandboxSession);
  if (bootstrappedBySession.get(cacheKey)?.has(identity)) {
    return;
  }

  await applyBootstrapRecipe({
    session: sandboxSession,
    recipe,
    identity,
    stateDirectory: harnessStateDirectoryPath({
      sandboxHomeDir: await resolveSandboxHomeDir({
        sandbox: sandboxSession,
        abortSignal,
      }),
    }),
    abortSignal,
  });

  let identities = bootstrappedBySession.get(cacheKey);
  if (identities == null) {
    identities = new Set();
    bootstrappedBySession.set(cacheKey, identities);
  }
  identities.add(identity);
}
