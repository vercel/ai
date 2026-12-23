import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';

export const agent = new HarnessAgent({
  id: 'ai-sdk-basic',
  telemetry: { functionId: 'ai-sdk-basic' },
  harness: createAiSdk({
    tools: createAiSdkBuiltinTools(),
  }),
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
});
