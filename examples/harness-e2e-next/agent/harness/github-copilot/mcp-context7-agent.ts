import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { githubCopilot } from '@ai-sdk/harness-github-copilot';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7GitHubCopilotHarnessAgent = new HarnessAgent({
  harness: githubCopilot,
  mcpServers: {
    context7: { url: 'https://mcp.context7.com/mcp' },
  },
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/github-copilot/mcp-context7',
      }),
    ],
  },
});

export type McpContext7GitHubCopilotHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof mcpContext7GitHubCopilotHarnessAgent.tools>
>;
