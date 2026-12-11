import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex-v2';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

export const agent = new HarnessAgent({
  id: 'codex-mcp-context7',
  harness: codex,
  world: getWorld(),
  getSandboxSession,
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  mcpServers: {
    context7: { url: 'https://mcp.context7.com/mcp' },
  },
});

export type CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
