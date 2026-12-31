import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import type { HarnessV2NetworkSandboxSession } from './harness-v2-network-sandbox-session';

/**
 * Sandbox session scoped to a drive's `workDir` and guarded by host-side
 * resource safeguards, as returned by `HarnessV2DriveContext.sandbox()`.
 *
 * Every session handed to a `HarnessV2` adapter is wrapped by
 * `createScopedSandboxSession`, which:
 * - resolves relative file paths and defaults `run()` / `spawn()`
 *   `workingDirectory` against the drive's `workDir`,
 * - enforces a default and ceiling `maxOutputLength` on `run()` (8 MiB of
 *   UTF-16 code units per stream by default; omitting `maxOutputLength` is
 *   still bounded),
 * - caps `readFile()`, `readBinaryFile()`, and `readTextFile()` at 10 MiB by
 *   default, and
 * - caps `listDirectory()` at 10,000 entries by default.
 *
 * A network sandbox session remains a `HarnessV2NetworkSandboxSession`, with
 * `workDir` as its `defaultWorkingDirectory`.
 */
export type HarnessV2ScopedSandboxSession =
  | SandboxSession
  | HarnessV2NetworkSandboxSession;
