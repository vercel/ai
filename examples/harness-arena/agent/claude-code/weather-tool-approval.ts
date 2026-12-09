import { getSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code-v2';

export const agent = new HarnessAgent({
  id: 'claude-code-weather-tool-approval',
  telemetry: { functionId: 'claude-code-weather-tool-approval' },
  harness: claudeCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  tools: {
    weather: weatherTool,
  },
  toolApproval: {
    weather: 'user-approval',
  },
});
