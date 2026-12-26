import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createGitHubCopilot } from '@ai-sdk/harness-github-copilot';
import type { InferUITools, UIMessage } from 'ai';

export const mcpContext7GitHubCopilotHarnessAgent = new HarnessAgent({
  harness: createGitHubCopilot({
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
