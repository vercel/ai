import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { badMarkerTool } from '@/lib/bad-marker-tool';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';

export const agent = new HarnessAgent({
  id: 'claude-code-mcp-context7',
  harness: claudeCode,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: claudeCode }),
  tools: { badMarker: badMarkerTool, addNote: addNoteTool },
  mcpServers: {
    context7: { url: 'https://mcp.context7.com/mcp' },
  },
});

export type ClaudeCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
