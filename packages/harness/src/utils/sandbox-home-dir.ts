import path from 'node:path';
import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';
import {
  MAX_PATH_OUTPUT_LENGTH,
  isSandboxOutputTruncated,
} from './sandbox-output-limits';

const HOME_DIR_CACHE_SYMBOL = Symbol.for(
  'vercel.ai.harness.sandboxHomeDirCache',
);

const SANDBOX_CACHE_KEYS_SYMBOL = Symbol.for(
  'vercel.ai.harness.sandboxCacheKeys',
);

/*
 * Maps every `SandboxSession` (raw or wrapped) to an opaque, empty, frozen
 * token object used purely as a `WeakMap` cache key. Storing tokens in a
 * `WeakMap` rather than attaching a reference to the underlying session on
 * wrappers ensures restricted sandbox views never expose the privileged
 * session object.
 *
 * Shared via a process-wide Symbol so `@ai-sdk/harness/agent` and
 * `@ai-sdk/harness/utils` (built as separate entry-point bundles) resolve the
 * same cache key for a session and its scoped wrappers.
 */
function getSandboxCacheKeyMap(): WeakMap<Experimental_SandboxSession, object> {
  const holder = globalThis as typeof globalThis & {
    [SANDBOX_CACHE_KEYS_SYMBOL]?: WeakMap<Experimental_SandboxSession, object>;
  };
  let map = holder[SANDBOX_CACHE_KEYS_SYMBOL];
  if (map == null) {
    map = new WeakMap<Experimental_SandboxSession, object>();
    holder[SANDBOX_CACHE_KEYS_SYMBOL] = map;
  }
  return map;
}

const sandboxCacheKeys = getSandboxCacheKeyMap();

/**
 * Returns the opaque `WeakMap` cache key associated with `sandbox`, allocating
 * one if it has not been seen yet.
 */
export function getSandboxCacheKey(
  sandbox: Experimental_SandboxSession,
): object {
  const existing = sandboxCacheKeys.get(sandbox);
  if (existing != null) {
    return existing;
  }
  const key: object = Object.freeze(Object.create(null));
  sandboxCacheKeys.set(sandbox, key);
  return key;
}

/**
 * Associates `wrapper` with the same opaque cache key as `parent` without
 * exposing `parent` on `wrapper`.
 */
export function linkSandboxCacheKey(options: {
  wrapper: Experimental_SandboxSession;
  parent: Experimental_SandboxSession;
}): void {
  sandboxCacheKeys.set(options.wrapper, getSandboxCacheKey(options.parent));
}

function getHomeDirCache(): WeakMap<object, string> {
  const holder = globalThis as typeof globalThis & {
    [HOME_DIR_CACHE_SYMBOL]?: WeakMap<object, string>;
  };
  let cache = holder[HOME_DIR_CACHE_SYMBOL];
  if (cache == null) {
    cache = new WeakMap<object, string>();
    holder[HOME_DIR_CACHE_SYMBOL] = cache;
  }
  return cache;
}

const homeDirByKey = getHomeDirCache();

/**
 * Returns whether `homeDir` is an absolute POSIX path or a Windows
 * drive-rooted path (`C:\...` or `C:/...`).
 */
function isAbsoluteSandboxHomeDir(homeDir: string): boolean {
  return path.posix.isAbsolute(homeDir) || /^[A-Za-z]:[\\/]/.test(homeDir);
}

/**
 * Resolves the sandbox user's `$HOME` directory, caching resolved values by
 * opaque sandbox cache key. Concurrent callers run with their own
 * `abortSignal` so one caller's cancellation never aborts another.
 */
export async function resolveSandboxHomeDir({
  sandbox,
  abortSignal,
}: {
  sandbox: Experimental_SandboxSession;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const cacheKey = getSandboxCacheKey(sandbox);
  const cached = homeDirByKey.get(cacheKey);
  if (cached != null) {
    return cached;
  }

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
  if (result.exitCode !== 0 || !homeDir || !isAbsoluteSandboxHomeDir(homeDir)) {
    throw new Error(
      `Unable to resolve sandbox HOME directory: ${result.stderr || result.stdout}`,
    );
  }
  homeDirByKey.set(cacheKey, homeDir);
  return homeDir;
}
