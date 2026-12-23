import { createGetSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi';

export const agent = new HarnessAgent({
  id: 'pi-weather-tool-approval',
  telemetry: { functionId: 'pi-weather-tool-approval' },
  harness: pi,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: pi }),
  tools: {
    weather: weatherTool,
  },
  toolApproval: {
    weather: 'user-approval',
  },
});
