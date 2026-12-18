import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

export const agent = new HarnessAgent({
  id: 'opencode-recipe-structured-output',
  harness: openCode,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: openCode }),
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  output: recipeStructuredOutput,
});

export type OpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
