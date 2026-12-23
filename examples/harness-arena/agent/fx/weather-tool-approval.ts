import { createGetSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';

export const agent = new HarnessAgent({
  id: 'fx-weather-tool-approval',
  telemetry: { functionId: 'fx-weather-tool-approval' },
  harness: fx,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: fx }),
  tools: {
    weather: weatherTool,
  },
  toolApproval: {
    weather: 'user-approval',
  },
});
