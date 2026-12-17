import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createCursor } from '@ai-sdk/harness-cursor';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7CursorHarnessAgent = new HarnessAgent({
  harness: createCursor({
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
        dir: '.harness-observability/cursor/mcp-context7',
      }),
    ],
  },
});

export type McpContext7CursorHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7CursorHarnessAgent.tools>
>;
