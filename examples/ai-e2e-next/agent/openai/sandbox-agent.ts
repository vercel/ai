import { sandboxShellTool } from '@/tool/sandbox-shell-tool';
import { openai } from '@ai-sdk/openai';
import { ToolLoopAgent, type InferAgentUIMessage } from 'ai';

export const sandboxAgent = new ToolLoopAgent({
  model: openai('gpt-6-astra'),
  instructions: 'You are a helpful assistant that can run shell commands.',
  tools: {
    shell: sandboxShellTool(),
  },
});

export type SandboxAgentUIMessage = InferAgentUIMessage<
  typeof sandboxAgent,
  { sandboxName?: string }
>;
