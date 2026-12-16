import type { Experimental_SandboxWorkspace as SandboxWorkspace } from '@ai-sdk/provider-utils';
import { runBoundedSandboxCommand } from './run-sandbox-command';
import { MAX_EXISTENCE_CHECK_OUTPUT_LENGTH } from './sandbox-output-limits';

/**
 * Whether `path` exists in the sandbox, without reading its contents.
 *
 * Reading a sandbox-writable file would let its contents exhaust host memory,
 * so this only runs a bounded existence probe. The path is passed through the
 * environment instead of being interpolated into the command, and the output
 * is capped because the sandbox controls it.
 *
 * `test` exits 0 when the path exists and 1 when it does not. Any other exit
 * code throws, so a failed probe is never reported as "exists".
 */
export async function sandboxPathExists({
  sandbox,
  path,
  abortSignal,
}: {
  sandbox: SandboxWorkspace;
  path: string;
  abortSignal?: AbortSignal;
}): Promise<boolean> {
  const result = await runBoundedSandboxCommand({
    workspace: sandbox,
    command: 'test -e "$SANDBOX_PATH"',
    env: { SANDBOX_PATH: path },
    maxOutputLength: MAX_EXISTENCE_CHECK_OUTPUT_LENGTH,
    abortSignal,
  });
  if (result.exitCode === 0) return true;
  if (result.exitCode === 1) return false;
  throw new Error(
    `Failed to check whether sandbox path exists (exit ${result.exitCode}): ${path}${result.stderr ? `\n${result.stderr}` : ''}`,
  );
}
