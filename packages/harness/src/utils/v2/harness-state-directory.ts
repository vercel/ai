import { posix } from 'node:path';

/**
 * Fixed directory, relative to the sandbox's own HOME, that holds every
 * piece of state the harness machinery generates.
 */
const HARNESS_STATE_DIRECTORY_NAME = '.ai-sdk-harness';

/**
 * Encodes an arbitrary string as exactly one filesystem path segment. The
 * mapping is injective: distinct inputs always produce distinct segments, and
 * the result never contains a path separator or resolves to `.` or `..`. This
 * makes it safe to join the result below a fixed parent directory without the
 * joined path escaping that parent or aliasing another input's directory.
 * Strings containing lone UTF-16 surrogates throw a `URIError`.
 */
function encodeHarnessPathSegment(value: string): string {
  const encoded = encodeURIComponent(value);
  if (encoded === '') return '%';
  if (encoded === '.') return '%2E';
  if (encoded === '..') return '%2E%2E';
  return encoded;
}

/**
 * Returns the per-session harness state path under
 * `<homeDir>/.ai-sdk-harness/agent-runs/<encodedSessionId>` (plus an optional
 * `relativePath` within that directory). Session IDs occupy one encoded path
 * segment, so path separators and parent-directory references cannot move
 * session data outside the harness state directory.
 */
export function harnessSessionDataDirectoryPath({
  homeDir,
  sessionId,
  relativePath,
}: {
  /**
   * Home directory of the sandbox user.
   */
  homeDir: string;

  /**
   * Session identifier, encoded as a single path segment.
   */
  sessionId: string;

  /**
   * Optional relative path within the session data directory.
   */
  relativePath?: string;
}): string {
  return relativePath !== undefined
    ? posix.join(
        homeDir,
        HARNESS_STATE_DIRECTORY_NAME,
        'agent-runs',
        encodeHarnessPathSegment(sessionId),
        relativePath,
      )
    : posix.join(
        homeDir,
        HARNESS_STATE_DIRECTORY_NAME,
        'agent-runs',
        encodeHarnessPathSegment(sessionId),
      );
}

/**
 * Returns the per-harness state path under
 * `<homeDir>/.ai-sdk-harness/harness/<encodedHarnessId>` (plus an optional
 * `relativePath` within that directory). Harness IDs occupy one encoded path
 * segment, so path separators and parent-directory references cannot move
 * harness data outside the harness state directory.
 */
export function harnessDataDirectoryPath({
  homeDir,
  harnessId,
  relativePath,
}: {
  /**
   * Home directory of the sandbox user.
   */
  homeDir: string;

  /**
   * Harness identifier, encoded as a single path segment.
   */
  harnessId: string;

  /**
   * Optional relative path within the harness data directory.
   */
  relativePath?: string;
}): string {
  return relativePath !== undefined
    ? posix.join(
        homeDir,
        HARNESS_STATE_DIRECTORY_NAME,
        'harness',
        encodeHarnessPathSegment(harnessId),
        relativePath,
      )
    : posix.join(
        homeDir,
        HARNESS_STATE_DIRECTORY_NAME,
        'harness',
        encodeHarnessPathSegment(harnessId),
      );
}
