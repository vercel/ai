import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { cursor } from '@ai-sdk/harness-cursor';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7CursorHarnessAgent = new HarnessAgent({
  harness: cursor,
  mcpServers: {
    context7: { url: 'https://mcp.context7.com/mcp' },
  },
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
