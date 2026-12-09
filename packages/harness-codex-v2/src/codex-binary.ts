import type { HarnessV2Bootstrap } from '@ai-sdk/harness';
import { harnessStateDirectoryPath } from '@ai-sdk/harness/utils';
import { posix } from 'node:path';

/**
 * Version of Codex that runs in the sandbox. The adapter speaks the
 * app-server protocol of this release.
 */
export const CODEX_VERSION = '0.172.0';

/**
 * Directory of the bootstrap recipe, relative to the sandbox's harness state
 * directory. Kept apart from the v1 adapter's directory.
 */
export const CODEX_BOOTSTRAP_DIR = '.harness-bootstrap/codex-v2';

/**
 * Returns the bootstrap recipe that prepares a sandbox for Codex. It installs
 * Codex's official npm package, whose optional dependencies carry the native
 * binary of the sandbox's platform, then checks that the binary runs.
 */
export function getCodexBootstrap(): HarnessV2Bootstrap {
  return {
    harnessId: 'codex',
    bootstrapDir: CODEX_BOOTSTRAP_DIR,
    files: [
      {
        path: posix.join(CODEX_BOOTSTRAP_DIR, 'package.json'),
        content: `${JSON.stringify({
          private: true,
          dependencies: { '@openai/codex': CODEX_VERSION },
        })}\n`,
      },
    ],
    commands: [
      { command: 'npm install --no-audit --no-fund' },
      { command: './node_modules/.bin/codex --version' },
    ],
  };
}

/**
 * Returns the absolute path of the `codex` binary that the bootstrap recipe
 * installed in a sandbox with the given home directory.
 */
export function getCodexExecutablePath(options: {
  /**
   * Home directory of the sandbox.
   */
  sandboxHomeDir: string;
}): string {
  return posix.join(
    harnessStateDirectoryPath({ sandboxHomeDir: options.sandboxHomeDir }),
    CODEX_BOOTSTRAP_DIR,
    'node_modules/.bin/codex',
  );
}
