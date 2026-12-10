import {
  createTextOutputCapture,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';

export type BoundedSandboxCommandResult = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutLength: number;
  readonly stderrLength: number;
};

async function captureBoundedStream(
  stream: ReadableStream<Uint8Array>,
  maxLength: number,
): Promise<{ text: string; length: number }> {
  const capture = createTextOutputCapture({ maxLength });
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value != null && value.byteLength > 0) {
        capture.append(decoder.decode(value, { stream: true }));
      }
    }
    const tail = decoder.decode();
    if (tail.length > 0) {
      capture.append(tail);
    }
  } finally {
    reader.releaseLock();
  }

  return { text: capture.text, length: capture.length };
}

/**
 * Run a sandbox command through `workspace.spawn()` while bounding the amount
 * of stdout and stderr kept in host memory.
 */
export async function runBoundedSandboxCommand({
  workspace,
  command,
  workingDirectory,
  env,
  abortSignal,
  maxOutputLength,
}: {
  readonly workspace: SandboxWorkspace;
  readonly command: string;
  readonly workingDirectory?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly abortSignal?: AbortSignal;
  readonly maxOutputLength: number;
}): Promise<BoundedSandboxCommandResult> {
  abortSignal?.throwIfAborted();
  const proc = await workspace.spawn({
    command,
    ...(workingDirectory !== undefined ? { workingDirectory } : {}),
    ...(env !== undefined ? { env } : {}),
    abortSignal,
    stdin: 'ignore',
  });

  const [stdout, stderr, { exitCode }] = await Promise.all([
    captureBoundedStream(proc.stdout, maxOutputLength),
    captureBoundedStream(proc.stderr, maxOutputLength),
    proc.exited,
  ]);

  abortSignal?.throwIfAborted();

  return {
    exitCode,
    stdout: stdout.text,
    stderr: stderr.text,
    stdoutLength: stdout.length,
    stderrLength: stderr.length,
  };
}
