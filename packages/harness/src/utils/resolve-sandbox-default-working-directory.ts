import { posix } from 'node:path';
import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import { runBoundedSandboxCommand } from './run-sandbox-command';
import {
  MAX_PATH_OUTPUT_LENGTH,
  isSandboxOutputTruncated,
} from './sandbox-output-limits';

export async function resolveSandboxDefaultWorkingDirectory({
  sandbox,
  abortSignal,
}: {
  readonly sandbox: Sandbox | SandboxWorkspace;
  readonly abortSignal?: AbortSignal;
}): Promise<string> {
  const workspace = 'workspace' in sandbox ? sandbox.workspace : sandbox;
  const result = await runBoundedSandboxCommand({
    workspace,
    command: 'pwd',
    maxOutputLength: MAX_PATH_OUTPUT_LENGTH,
    abortSignal,
  });
  if (isSandboxOutputTruncated(result)) {
    // A truncated prefix is not a usable path and must not be accepted.
    throw new Error(
      `Failed to resolve sandbox default working directory: output exceeded ${MAX_PATH_OUTPUT_LENGTH} characters.`,
    );
  }
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to resolve sandbox default working directory (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }

  const cwd = result.stdout.trim();
  if (!posix.isAbsolute(cwd)) {
    throw new Error(
      `Failed to resolve sandbox default working directory: expected an absolute path, got ${JSON.stringify(cwd)}.`,
    );
  }
  return cwd === '/' ? cwd : cwd.replace(/\/+$/, '');
}
