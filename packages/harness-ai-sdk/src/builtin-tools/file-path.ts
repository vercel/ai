/**
 * Rejects a model-supplied file path that the approval engine and the scoped
 * sandbox session would resolve to different files.
 *
 * HarnessV2's approval engine expands a leading `~` or `~/...` against the
 * sandbox user's home directory, while the scoped sandbox session resolves a
 * relative `readFile`/`writeFile` path against the session work directory.
 * `~/../protected.txt` is therefore authorized as `$HOME/../protected.txt` but
 * resolves to `$WORKDIR/protected.txt`, so a path rule on the workspace file
 * would not apply. These tools support workspace-relative and absolute paths
 * only, and reject home-relative paths before the sandbox is asked to run.
 */
export function assertSupportedFilePath(options: {
  /**
   * Name of the built-in tool rejecting the path, used in the error message.
   */
  readonly toolName: 'readFile' | 'writeFile';

  /**
   * Raw path supplied by the model.
   */
  readonly path: string;
}): void {
  const { toolName, path } = options;
  if (path === '~' || path.startsWith('~/') || path.startsWith('~\\')) {
    throw new Error(
      `The ${toolName} tool does not support home-relative paths: '${path}'. ` +
        'Use a path relative to the workspace or an absolute path instead.',
    );
  }
}
