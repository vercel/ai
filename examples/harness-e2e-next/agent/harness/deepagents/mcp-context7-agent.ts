import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createDeepAgents } from '@ai-sdk/harness-deepagents';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7DeepAgentsHarnessAgent = new HarnessAgent({
  harness: createDeepAgents({
    mcpServers: {
      context7: {
        transport: 'http',
        url: 'https://mcp.context7.com/mcp',
      },
    },
  }),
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
