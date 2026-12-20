import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { createGetSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';

export const agent = new HarnessAgent({
  id: 'opencode-stock-price-skill',
  harness: openCode,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: openCode }),
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  skills: [stockPriceLookupSkill],
});

export type OpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
