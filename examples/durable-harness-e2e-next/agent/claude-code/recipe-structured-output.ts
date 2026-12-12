import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code-v2';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

/**
 * The Claude Code agent that answers each prompt with a structured recipe.
 */
export const agent = new HarnessAgent({
  id: 'claude-code-recipe-structured-output',
  harness: claudeCode,
  world: getWorld(),
  getSandboxSession,
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  output: recipeStructuredOutput,
});

export type ClaudeCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
