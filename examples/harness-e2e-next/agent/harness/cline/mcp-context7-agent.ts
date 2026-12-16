import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createCline } from '@ai-sdk/harness-cline';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7ClineHarnessAgent = new HarnessAgent({
  harness: createCline({
    mcpServers: {
      context7: {
        type: 'streamableHttp',
        url: 'https://mcp.context7.com/mcp',
      },
    },
  }),
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/cline/mcp-context7',
      }),
    ],
  },
});

export type McpContext7ClineHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7ClineHarnessAgent.tools>
>;
