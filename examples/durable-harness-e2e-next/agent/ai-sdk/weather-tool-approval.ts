import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import type { InferUITools, UIMessage } from 'ai';
import { addNoteTool } from '@/lib/add-note-tool';
import { getSandboxSession } from '@/lib/sandbox';
import { weatherTool } from '@/lib/weather-tool';
import { getWorld } from '@/lib/world';

/**
 * The AI SDK agent whose host tools each require user approval before running.
 */
export const agent = new HarnessAgent({
  id: 'ai-sdk-weather-tool-approval',
  harness: createAiSdk({
    tools: createAiSdkBuiltinTools({ toolSearch: true }),
  }),
  world: getWorld(),
  getSandboxSession,
  tools: { weather: weatherTool, addNote: addNoteTool },
  toolApproval: { weather: 'user-approval', addNote: 'user-approval' },
});

export type AiSdkHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof agent.tools>
>;
