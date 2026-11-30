import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx-v2';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { getSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';

export const agent = new HarnessAgent({
  id: 'fx-stock-price-skill',
  harness: fx,
  world: getWorld(),
  getSandboxSession,
  sandboxConfig: { workDir: '.' },
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  skills: [stockPriceLookupSkill],
});

export type FxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
