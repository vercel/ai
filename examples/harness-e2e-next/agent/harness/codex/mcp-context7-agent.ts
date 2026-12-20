import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7CodexHarnessAgent = new HarnessAgent({
  harness: codex,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: codex,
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
        dir: '.harness-observability/codex/mcp-context7',
      }),
    ],
  },
});

export type McpContext7CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7CodexHarnessAgent.tools>
>;
