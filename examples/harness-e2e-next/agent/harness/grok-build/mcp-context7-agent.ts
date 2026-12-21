import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createGrokBuild } from '@ai-sdk/harness-grok-build';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7GrokBuildHarnessAgent = new HarnessAgent({
  harness: createGrokBuild({
    mcpServers: {
      context7: {
        type: 'http',
        url: 'https://mcp.context7.com/mcp',
        headers: [],
      },
    },
  }),
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/grok-build/mcp-context7',
      }),
    ],
  },
});

export type McpContext7GrokBuildHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7GrokBuildHarnessAgent.tools>
>;
