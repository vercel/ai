import { getSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi-v2';

export const agent = new HarnessAgent({
  id: 'pi-stock-price-skill',
  telemetry: { functionId: 'pi-stock-price-skill' },
  harness: pi,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  skills: [stockPriceLookupSkill],
});
