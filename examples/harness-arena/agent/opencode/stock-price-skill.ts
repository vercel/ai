import { createGetSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';

export const agent = new HarnessAgent({
  id: 'opencode-stock-price-skill',
  telemetry: { functionId: 'opencode-stock-price-skill' },
  harness: openCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: openCode }),
  skills: [stockPriceLookupSkill],
});
