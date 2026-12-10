import type { HarnessV2Bootstrap } from '@ai-sdk/harness';
import { harnessStateDirectoryPath } from '@ai-sdk/harness/utils';
import { posix } from 'node:path';

/**
 * Version of Claude Code that runs in the sandbox: the release that the
 * `@anthropic-ai/claude-agent-sdk` dependency of this package bundles, so
 * that the SDK on the host and the `claude` binary in the sandbox speak the
 * same control protocol.
 */
export const CLAUDE_CODE_BINARY_VERSION = '2.1.319';

/**
 * Directory of the bootstrap recipe, relative to the sandbox's harness state
 * directory. Kept apart from the v1 adapter's directory.
 */
export const CLAUDE_CODE_BOOTSTRAP_DIR = '.harness-bootstrap/claude-code-v2';

/**
 * Returns the bootstrap recipe that prepares a sandbox for Claude Code. It
 * installs Claude Code's official npm package, whose install script picks the
 * native binary of the sandbox's platform, then checks that the binary runs.
 */
export function getClaudeCodeBootstrap(): HarnessV2Bootstrap {
  return {
    harnessId: 'claude-code',
    bootstrapDir: CLAUDE_CODE_BOOTSTRAP_DIR,
    files: [
      {
        path: posix.join(CLAUDE_CODE_BOOTSTRAP_DIR, 'package.json'),
        content: `${JSON.stringify({
          private: true,
          dependencies: {
            '@anthropic-ai/claude-code': CLAUDE_CODE_BINARY_VERSION,
          },
        })}\n`,
      },
    ],
    commands: [
      { command: 'npm install --no-audit --no-fund' },
      { command: './node_modules/.bin/claude --version' },
    ],
  };
}

/**
 * Returns the absolute path of the `claude` binary that the bootstrap recipe
 * installed in a sandbox with the given home directory.
 */
export function getClaudeCodeExecutablePath(options: {
  /**
   * Home directory of the sandbox.
   */
  sandboxHomeDir: string;
}): string {
  return posix.join(
    harnessStateDirectoryPath({ sandboxHomeDir: options.sandboxHomeDir }),
    CLAUDE_CODE_BOOTSTRAP_DIR,
    'node_modules/.bin/claude',
  );
}
