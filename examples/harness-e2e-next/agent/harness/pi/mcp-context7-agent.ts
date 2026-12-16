import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7PiHarnessAgent = new HarnessAgent({
  harness: pi,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: pi,
      sandboxId,
      abortSignal,
    }),
  mcpServers: {
    context7: { url: 'https://mcp.context7.com/mcp' },
  },
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/pi/mcp-context7',
      }),
    ],
  },
});

export type McpContext7PiHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7PiHarnessAgent.tools>
>;
