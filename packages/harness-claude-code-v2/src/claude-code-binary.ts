import type { HarnessV2Bootstrap } from '@ai-sdk/harness';
import { harnessStateDirectoryPath } from '@ai-sdk/harness/utils';
import { posix } from 'node:path';

/**
 * Version of the Claude Agent SDK the host drives Claude Code with. The
 * sandbox runs the `claude` binary of the same release, so that both sides
 * speak the same control protocol. Matches the `@anthropic-ai/claude-agent-sdk`
 * dependency of this package.
 */
export const CLAUDE_AGENT_SDK_VERSION = '0.3.319';

/**
 * Directory of the bootstrap recipe, relative to the sandbox's harness state
 * directory. Kept apart from the v1 adapter's directory.
 */
export const CLAUDE_CODE_BOOTSTRAP_DIR = '.harness-bootstrap/claude-code-v2';

/**
 * Installs the `claude` binary of the SDK's platform package that matches the
 * sandbox's architecture and C library, and links it at a stable path.
 */
const INSTALL_COMMAND = [
  'set -e',
  'case "$(uname -m)" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;; esac',
  'libc=""',
  'if ldd --version 2>&1 | grep -qi musl; then libc=-musl; fi',
  `package="@anthropic-ai/claude-agent-sdk-linux-$arch$libc"`,
  `npm install --no-audit --no-fund --no-save "$package@${CLAUDE_AGENT_SDK_VERSION}"`,
  'ln -sf "$PWD/node_modules/$package/claude" claude',
  './claude --version',
].join('\n');

/**
 * Returns the bootstrap recipe that prepares a sandbox for Claude Code.
 */
export function getClaudeCodeBootstrap(): HarnessV2Bootstrap {
  return {
    harnessId: 'claude-code',
    bootstrapDir: CLAUDE_CODE_BOOTSTRAP_DIR,
    files: [
      {
        path: posix.join(CLAUDE_CODE_BOOTSTRAP_DIR, 'package.json'),
        content: `${JSON.stringify({ private: true })}\n`,
      },
    ],
    commands: [{ command: INSTALL_COMMAND }],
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
    'claude',
  );
}
