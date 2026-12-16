import path from 'node:path';
import type { Experimental_SandboxWorkspace } from '@ai-sdk/provider-utils';
import { runBoundedSandboxCommand } from './run-sandbox-command';
import {
  MAX_PATH_OUTPUT_LENGTH,
  isSandboxOutputTruncated,
} from './sandbox-output-limits';

export async function resolveSandboxHomeDir({
  sandbox,
  abortSignal,
}: {
  sandbox: Experimental_SandboxWorkspace;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const result = await runBoundedSandboxCommand({
    workspace: sandbox,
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
}
