import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { createGetSandboxSession } from '@/lib/sandbox';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import { getWorld } from '@/lib/world';

export const agent = new HarnessAgent({
  id: 'codex-stock-price-skill',
  harness: codex,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: codex }),
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  skills: [stockPriceLookupSkill],
});

export type CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
