import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

/**
 * The Codex agent. Durable, since it is given a World other than an
 * `InMemoryWorld`: its `id` is recorded on its sessions' runs, and background
 * drives look the agent up by it.
 */
export const agent = new HarnessAgent({
  id: 'codex-builtin-tool-approval',
  harness: codex,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: codex }),
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  builtinToolApprovalPolicy,
});

export type CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
