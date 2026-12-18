import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import type { InferUITools, UIMessage } from 'ai';

const harness = createAiSdk({
  tools: createAiSdkBuiltinTools({ toolSearch: true }),
});

export const mcpContext7AiSdkHarnessAgent = new HarnessAgent({
  harness,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness,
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
        dir: '.harness-observability/ai-sdk/mcp-context7',
      }),
    ],
  },
});

export type McpContext7AiSdkHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7AiSdkHarnessAgent.tools>
>;
