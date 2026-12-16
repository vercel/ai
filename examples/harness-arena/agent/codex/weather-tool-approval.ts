import { createGetSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';

export const agent = new HarnessAgent({
  id: 'codex-weather-tool-approval',
  telemetry: { functionId: 'codex-weather-tool-approval' },
  harness: codex,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: codex }),
  tools: {
    weather: weatherTool,
  },
  toolApproval: {
    weather: 'user-approval',
  },
});
