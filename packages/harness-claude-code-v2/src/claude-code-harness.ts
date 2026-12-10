import type { HarnessV2 } from '@ai-sdk/harness';
import { CLAUDE_CODE_AUTHENTICATION } from './claude-code-auth';
import { getClaudeCodeBootstrap } from './claude-code-binary';
import { CLAUDE_CODE_BUILTIN_TOOLS } from './claude-code-builtin-tools';
import { ClaudeCodeDrive } from './claude-code-drive';

const CLAUDE_CODE_HARNESS_ID = 'claude-code' as const;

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
export function createClaudeCode(): HarnessV2<
  typeof CLAUDE_CODE_BUILTIN_TOOLS
> {
  return {
    specificationVersion: 'harness-v2',
    harnessId: CLAUDE_CODE_HARNESS_ID,
    builtinTools: CLAUDE_CODE_BUILTIN_TOOLS,
    authentication: CLAUDE_CODE_AUTHENTICATION,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: true,
    },
    async getBootstrap() {
      return getClaudeCodeBootstrap();
    },
    async drive({ sessionId, context }) {
      await new ClaudeCodeDrive({
        context,
        sessionId,
      }).run();
    },
  };
}

/**
 * Default instance of the Claude Code harness adapter.
 */
export const claudeCode = createClaudeCode();
