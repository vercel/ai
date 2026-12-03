import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';

export const agent = new HarnessAgent({
  id: 'ai-sdk-basic',
  harness: createAiSdk({
    tools: createAiSdkBuiltinTools(),
  }),
  world: getWorld(),
  getSandboxSession,
});
