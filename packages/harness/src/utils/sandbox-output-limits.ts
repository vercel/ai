/*
 * Limits and truncation checks for output the harness reads back from a
 * sandbox on its own initiative, such as shell metadata or existence probes.
 * A sandbox workload controls what those commands print, so every automatic
 * call passes a fixed limit to `maxOutputLength`. Adapters that support the
 * option then keep only that many characters per stream in host memory.
 */

/**
 * A single sandbox path fits in this limit: POSIX `PATH_MAX` is 4096 bytes on
 * Linux, and `$HOME` and `pwd` must both fit in a path.
 */
export const MAX_PATH_OUTPUT_LENGTH = 4 * 1024;

/** Existence probes only need the exit code, so their output is discarded. */
export const MAX_EXISTENCE_CHECK_OUTPUT_LENGTH = 1024;

/** Command output that only ends up in an error message. */
export const MAX_DIAGNOSTIC_OUTPUT_LENGTH = 8 * 1024;

/**
 * Whether `run` returned a prefix shorter than the original stdout stream.
 * Adapters that ignore `maxOutputLength` return the full output without a
 * length, which counts as not truncated.
 */
export function isSandboxOutputTruncated(result: {
  stdout: string;
  stdoutLength?: number;
}): boolean {
  return (
    result.stdoutLength !== undefined &&
    result.stdoutLength > result.stdout.length
  );
}

/**
 * Suffix for an error message that quotes sandbox output, naming the kept
 * length when only a prefix of the stream is included.
 */
export function sandboxOutputTruncationNote(result: {
  stdout: string;
  stderr: string;
  stdoutLength?: number;
  stderrLength?: number;
}): string {
  const shown = result.stderr || result.stdout;
  const originalLength = result.stderr
    ? result.stderrLength
    : result.stdoutLength;
  if (
    shown.length === 0 ||
    originalLength === undefined ||
    originalLength <= shown.length
  ) {
    return '';
  }
  return `\n(output truncated at ${shown.length} of ${originalLength} characters)`;
}
