import { posix } from 'node:path';

/**
 * Fixed directory, relative to the sandbox's own HOME, that holds every
 * piece of state the harness machinery generates.
 */
const HARNESS_STATE_DIRECTORY_NAME = '.ai-sdk-harness';

/**
 * Fixed, non-configurable path for harness-generated state (bootstrap files,
 * markers, and `.agent-runs`) under the sandbox's own HOME, never under
 * `HarnessV1NetworkSandboxSession.defaultWorkingDirectory`. Resolve HOME with
 * `resolveSandboxHomeDir` when it is not already known. This works from
 * provider creation hooks that only have a plain sandbox session. The
 * framework also calls this with a symbolic `$HOME` when hashing bootstrap
 * recipes, so changes to the state path invalidate existing templates.
 */
export function harnessStateDirectoryPath({
  sandboxHomeDir,
}: {
  sandboxHomeDir: string;
}): string {
  return posix.join(sandboxHomeDir, HARNESS_STATE_DIRECTORY_NAME);
}

/**
 * Encode an arbitrary string as exactly one filesystem path segment. The
 * mapping is injective: distinct inputs always produce distinct segments, and
 * the result never contains a path separator or resolves to `.` or `..`. This
 * makes it safe to join the result below a fixed parent directory without the
 * joined path escaping that parent or aliasing another input's directory.
 * Strings containing lone UTF-16 surrogates throw a `URIError`.
 */
export function encodeHarnessPathSegment(value: string): string {
  const encoded = encodeURIComponent(value);
  if (encoded === '') return '%';
  if (encoded === '.') return '%2E';
  if (encoded === '..') return '%2E%2E';
  return encoded;
}

/**
 * Return the per-session harness state path under `.agent-runs`. Session IDs
 * occupy one encoded path segment, so path separators and parent-directory
 * references cannot move session data outside the harness state directory.
 */
export function harnessSessionDataDirectoryPath({
  stateDirectory,
  sessionId,
}: {
  stateDirectory: string;
  sessionId: string;
}): string {
  return posix.join(
    stateDirectory,
    '.agent-runs',
    encodeHarnessPathSegment(sessionId),
  );
}
