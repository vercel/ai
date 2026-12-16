import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { isWindows } from '../os';

/**
 * Returns the keyring account under which the Codex CLI stores its login for
 * `codexHome`, matching `compute_store_key` in Codex:
 * `cli|` + the first 16 hex chars of the SHA-256 of the canonical home path.
 *
 * Codex canonicalizes with Rust's `std::fs::canonicalize`, which on Windows
 * returns an extended-length path (`\\?\C:\...` or `\\?\UNC\server\share\...`).
 * Node's `realpath` strips that prefix, so it is added back on Windows.
 * When the path cannot be resolved, Codex hashes it unchanged.
 */
export async function getCodexKeyringAccount({
  codexHome,
  platform,
}: {
  codexHome: string;
  platform: NodeJS.Platform;
}): Promise<string> {
  let canonicalHome: string;
  try {
    canonicalHome = toRustCanonicalPath({
      path: await realpath(codexHome),
      platform,
    });
  } catch {
    canonicalHome = codexHome;
  }
  return `cli|${createHash('sha256')
    .update(canonicalHome)
    .digest('hex')
    .slice(0, 16)}`;
}

/**
 * Converts a path resolved by Node's `realpath` into the form Rust's
 * `std::fs::canonicalize` returns on the same platform.
 */
export function toRustCanonicalPath({
  path,
  platform,
}: {
  path: string;
  platform: NodeJS.Platform;
}): string {
  if (!isWindows(platform) || path.startsWith('\\\\?\\')) return path;
  return path.startsWith('\\\\')
    ? `\\\\?\\UNC\\${path.slice(2)}`
    : `\\\\?\\${path}`;
}
