import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';

/**
 * Sandbox scoped to a drive's `workDir` and guarded by host-side resource
 * safeguards, as returned by `HarnessV2DriveContext.sandbox()`.
 *
 * Every sandbox handed to a `HarnessV2` adapter is wrapped by
 * `createScopedSandbox`, whose `workspace`:
 * - resolves relative file paths and defaults `run()` / `spawn()`
 *   `workingDirectory` against the drive's `workDir`,
 * - enforces a default and ceiling output length on `run()` (8 MiB of UTF-16
 *   code units per stream by default via `spawn()`), and
 * - caps `readFiles()`, `readFile()`, `readBinaryFile()`, and `readTextFile()`
 *   at 10 MiB by default.
 */
export type HarnessV2ScopedSandboxSession = Sandbox;
