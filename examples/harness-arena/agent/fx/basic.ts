import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx-v2';

export const agent = new HarnessAgent({
  id: 'fx-basic',
  harness: fx,
  world: getWorld(),
  getSandboxSession,
});
