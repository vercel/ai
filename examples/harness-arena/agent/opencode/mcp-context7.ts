import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode-v2';

export const agent = new HarnessAgent({
  id: 'opencode-mcp-context7',
  telemetry: { functionId: 'opencode-mcp-context7' },
  harness: openCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  mcpServers: {
    context7: {
      url: 'https://mcp.context7.com/mcp',
    },
  },
});
