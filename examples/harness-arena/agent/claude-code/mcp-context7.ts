import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';

export const agent = new HarnessAgent({
  id: 'claude-code-mcp-context7',
  telemetry: { functionId: 'claude-code-mcp-context7' },
  harness: claudeCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: claudeCode }),
  mcpServers: {
    context7: {
      url: 'https://mcp.context7.com/mcp',
    },
  },
});
