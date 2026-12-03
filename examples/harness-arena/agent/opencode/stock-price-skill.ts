import { getSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode-v2';

export const agent = new HarnessAgent({
  id: 'opencode-stock-price-skill',
  harness: openCode,
  world: getWorld(),
  getSandboxSession,
  skills: [stockPriceLookupSkill],
});
