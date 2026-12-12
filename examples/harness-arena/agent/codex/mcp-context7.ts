import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex-v2';

export const agent = new HarnessAgent({
  id: 'codex-mcp-context7',
  telemetry: { functionId: 'codex-mcp-context7' },
  harness: codex,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  mcpServers: {
    context7: {
      url: 'https://mcp.context7.com/mcp',
    },
  },
});
