import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

/**
 * The Claude Code agent. Durable, since it is given a World other than an
 * `InMemoryWorld`: its `id` is recorded on its sessions' runs, and background
 * drives look the agent up by it.
 */
export const agent = new HarnessAgent({
  id: 'claude-code-basic',
  harness: claudeCode,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: claudeCode }),
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
});

export type ClaudeCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
