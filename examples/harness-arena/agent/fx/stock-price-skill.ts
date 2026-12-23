import { createGetSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';

export const agent = new HarnessAgent({
  id: 'fx-stock-price-skill',
  telemetry: { functionId: 'fx-stock-price-skill' },
  harness: fx,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: fx }),
  skills: [stockPriceLookupSkill],
});
