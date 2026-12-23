import { createGetSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';

const harness = createAiSdk({
  tools: createAiSdkBuiltinTools(),
});

export const agent = new HarnessAgent({
  id: 'ai-sdk-stock-price-skill',
  telemetry: { functionId: 'ai-sdk-stock-price-skill' },
  harness,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness }),
  skills: [stockPriceLookupSkill],
});
