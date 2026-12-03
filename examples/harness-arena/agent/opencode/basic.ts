import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode-v2';

export const agent = new HarnessAgent({
  id: 'opencode-basic',
  harness: openCode,
  world: getWorld(),
  getSandboxSession,
});
