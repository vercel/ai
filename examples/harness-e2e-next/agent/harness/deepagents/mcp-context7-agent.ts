import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { deepAgents } from '@ai-sdk/harness-deepagents';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7DeepAgentsHarnessAgent = new HarnessAgent({
  harness: deepAgents,
  mcpServers: {
    context7: { url: 'https://mcp.context7.com/mcp' },
  },
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/deepagents/mcp-context7',
      }),
    ],
  },
});

export type McpContext7DeepAgentsHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7DeepAgentsHarnessAgent.tools>
>;
