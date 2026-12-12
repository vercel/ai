import { getSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex-v2';

export const agent = new HarnessAgent({
  id: 'codex-stock-price-skill',
  telemetry: { functionId: 'codex-stock-price-skill' },
  harness: codex,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  skills: [stockPriceLookupSkill],
});
