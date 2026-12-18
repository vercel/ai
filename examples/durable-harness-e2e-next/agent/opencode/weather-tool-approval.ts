import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { createGetSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';

/**
 * The OpenCode agent whose tools each need the user's approval before they run.
 * A turn that calls them waits for the user's responses, which the chat
 * sends back with its next request.
 */
export const agent = new HarnessAgent({
  id: 'opencode-weather-tool-approval',
  harness: openCode,
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: openCode }),
  tools: { weather: weatherTool, addNote: addNoteTool },
  toolApproval: { weather: 'user-approval', addNote: 'user-approval' },
});

export type OpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
