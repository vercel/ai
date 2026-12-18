import { posix } from 'node:path';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { harnessStateDirectoryPath } from '../../utils/harness-state-directory-path';
import { resolveSandboxHomeDir } from '../../utils/sandbox-home-dir';
import { MAX_DIAGNOSTIC_OUTPUT_LENGTH } from '../../utils/sandbox-output-limits';
import { sandboxPathExists } from '../../utils/sandbox-path-exists';

export async function onBootstrapMarkerPath({
  session,
  bootstrapHash,
  abortSignal,
}: {
  session: SandboxSession;
  bootstrapHash: string;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(bootstrapHash),
    ),
  );
  const filename = Array.from(digest, byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return posix.join(
    harnessStateDirectoryPath({
      sandboxHomeDir: await resolveSandboxHomeDir({
        sandbox: session,
        abortSignal,
      }),
    }),
    '.on-bootstrap',
    `${filename}.ok`,
  );
}

export async function hasOnBootstrapMarker(options: {
  session: SandboxSession;
  bootstrapHash: string;
  abortSignal?: AbortSignal;
}): Promise<boolean> {
  // The marker is sandbox-writable, so only probe for its existence instead of
  // loading its contents into the host.
  return sandboxPathExists({
    sandbox: options.session,
    path: await onBootstrapMarkerPath(options),
    abortSignal: options.abortSignal,
  });
}

export async function writeOnBootstrapMarker(options: {
  session: SandboxSession;
  bootstrapHash: string;
  abortSignal?: AbortSignal;
}): Promise<void> {
  const path = await onBootstrapMarkerPath(options);
  const result = await options.session.run({
    command: 'mkdir -p "$MARKER_DIR"',
    env: { MARKER_DIR: posix.dirname(path) },
    // The output is only used in the error message below.
    maxOutputLength: MAX_DIAGNOSTIC_OUTPUT_LENGTH,
    abortSignal: options.abortSignal,
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Failed to create onBootstrap marker directory: ${result.stderr || result.stdout}`,
    );
  }
  await options.session.writeTextFile({
    path,
    content: '',
    abortSignal: options.abortSignal,
  });
}
