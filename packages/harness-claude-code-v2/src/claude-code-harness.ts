import type { HarnessV2 } from '@ai-sdk/harness';
import type { ClaudeCodeAuthMode } from './claude-code-auth';
import { getClaudeCodeBootstrap } from './claude-code-binary';
import { CLAUDE_CODE_BUILTIN_TOOLS } from './claude-code-builtin-tools';
import { ClaudeCodeDrive } from './claude-code-drive';

/**
 * Settings of the Claude Code harness adapter.
 */
export type ClaudeCodeSettings = {
  /**
   * How Claude Code reaches the model: `anthropic` for the Anthropic API
   * (`ANTHROPIC_API_KEY`), `ai-gateway` for AI Gateway (`AI_GATEWAY_API_KEY`
   * or `VERCEL_OIDC_TOKEN`). By default the Anthropic API when
   * `ANTHROPIC_API_KEY` is set, otherwise AI Gateway.
   */
  auth?: ClaudeCodeAuthMode;
};

/**
 * Creates the Claude Code harness adapter, which drives durable `HarnessAgent`
 * sessions with Claude Code running in the session's sandbox.
 *
 * The Claude Agent SDK runs in the host process and starts the `claude`
 * binary in the sandbox, which the adapter's bootstrap recipe installs. The
 * API key stays on the host: the sandbox proxy adds it to Claude Code's
 * requests, so the sandbox must support request transformations. Claude
 * Code's built-in tools (`Bash`, `Read`, `Write`, `Edit`, `Glob`, `Grep` and
 * `TodoWrite`) run in the sandbox and are gated by the host; the app's own
 * tools run in the host. A turn's `model` setting selects the model.
 */
export function createClaudeCode(
  settings: ClaudeCodeSettings = {},
): HarnessV2<typeof CLAUDE_CODE_BUILTIN_TOOLS> {
  return {
    specificationVersion: 'harness-v2',
    harnessId: 'claude-code',
    builtinTools: CLAUDE_CODE_BUILTIN_TOOLS,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: false,
    },
    async getBootstrap() {
      return getClaudeCodeBootstrap();
    },
    async drive({ sessionId, context }) {
      await new ClaudeCodeDrive({
        context,
        sessionId,
        authMode: settings.auth,
      }).run();
    },
  };
}

/**
 * Default instance of the Claude Code harness adapter.
 */
export const claudeCode = createClaudeCode();
