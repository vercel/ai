import path from 'node:path';
import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import {
  MAX_PATH_OUTPUT_LENGTH,
  isSandboxOutputTruncated,
} from './sandbox-output-limits';

const HOME_DIR_CACHE_SYMBOL = Symbol.for(
  'vercel.ai.harness.sandboxHomeDirCache',
);

export const ROOT_SANDBOX_SESSION_SYMBOL = Symbol.for(
  'vercel.ai.harness.rootSandboxSession',
);

type TaggedSandboxSession = Experimental_SandboxSession & {
  [ROOT_SANDBOX_SESSION_SYMBOL]?: Experimental_SandboxSession;
};

/**
 * Returns the unwrapped root `SandboxSession` object for wrapper sessions
 * (such as `createScopedSandboxSession`), or `sandbox` itself when unwrapped.
 */
export function getRootSandboxSession(
  sandbox: Experimental_SandboxSession,
): Experimental_SandboxSession {
  return (
    (sandbox as TaggedSandboxSession)[ROOT_SANDBOX_SESSION_SYMBOL] ?? sandbox
  );
}

/*
 * `@ai-sdk/harness/agent` and `@ai-sdk/harness/utils` are built as separate
 * entry-point bundles. Sharing the WeakMap via a process-wide Symbol ensures
 * `bootstrapSandbox` (in `agent`) and harness adapters (importing from `utils`)
 * share resolved `$HOME` lookups for the same underlying `SandboxSession`
 * object without keying by string `sandbox.id` across tenants.
 */
function getHomeDirCache(): WeakMap<
  Experimental_SandboxSession,
  Promise<string>
> {
  const holder = globalThis as typeof globalThis & {
    [HOME_DIR_CACHE_SYMBOL]?: WeakMap<
      Experimental_SandboxSession,
      Promise<string>
    >;
  };
  let cache = holder[HOME_DIR_CACHE_SYMBOL];
  if (cache == null) {
    cache = new WeakMap<Experimental_SandboxSession, Promise<string>>();
    holder[HOME_DIR_CACHE_SYMBOL] = cache;
  }
  return cache;
}

const homeDirBySession = getHomeDirCache();

/**
 * Resolves the sandbox user's `$HOME` directory, caching resolved and
 * in-flight lookups by root `SandboxSession` object identity. Rejected lookups
 * are evicted so transient failures can be retried.
 */
export async function resolveSandboxHomeDir({
  sandbox,
  abortSignal,
}: {
  sandbox: Experimental_SandboxSession;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const cacheKey = getRootSandboxSession(sandbox);
  const cached = homeDirBySession.get(cacheKey);
  if (cached != null) {
    return cached;
  }

  const lookup = (async () => {
    const result = await sandbox.run({
      command: 'printf "%s" "$HOME"',
      maxOutputLength: MAX_PATH_OUTPUT_LENGTH,
      abortSignal,
    });
    if (isSandboxOutputTruncated(result)) {
      // A truncated prefix is not a usable path and must not be accepted.
      throw new Error(
        `Unable to resolve sandbox HOME directory: output exceeded ${MAX_PATH_OUTPUT_LENGTH} characters.`,
      );
    }
    const homeDir = result.stdout.trim();
    if (result.exitCode !== 0 || !homeDir || !path.posix.isAbsolute(homeDir)) {
      throw new Error(
        `Unable to resolve sandbox HOME directory: ${result.stderr || result.stdout}`,
      );
    }
    return homeDir;
  })();

  homeDirBySession.set(cacheKey, lookup);

  lookup.catch(() => {
    if (homeDirBySession.get(cacheKey) === lookup) {
      homeDirBySession.delete(cacheKey);
    }
  });

  return lookup;
}
