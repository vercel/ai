import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7FxHarnessAgent = new HarnessAgent({
  harness: fx,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: fx,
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
        dir: '.harness-observability/fx/mcp-context7',
      }),
    ],
  },
});

export type McpContext7FxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7FxHarnessAgent.tools>
>;
