import { createGetSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';

export const agent = new HarnessAgent({
  id: 'opencode-weather-tool-approval',
  telemetry: { functionId: 'opencode-weather-tool-approval' },
  harness: openCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: openCode }),
  tools: {
    weather: weatherTool,
  },
  toolApproval: {
    weather: 'user-approval',
  },
});
