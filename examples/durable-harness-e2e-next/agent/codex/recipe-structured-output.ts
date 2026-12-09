import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex-v2';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

/**
 * The Codex agent that answers each prompt with a structured recipe.
 */
export const agent = new HarnessAgent({
  id: 'codex-recipe-structured-output',
  harness: codex,
  world: getWorld(),
  getSandboxSession,
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  output: recipeStructuredOutput,
});

export type CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
