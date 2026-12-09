import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx-v2';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

/**
 * The fx agent. Durable, since it is given a World other than an
 * `InMemoryWorld`: its `id` is recorded on its sessions' runs, and background
 * drives look the agent up by it.
 */
export const agent = new HarnessAgent({
  id: 'fx-builtin-tool-approval',
  harness: fx,
  world: getWorld(),
  getSandboxSession,
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  builtinToolApprovalPolicy,
});

export type FxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
