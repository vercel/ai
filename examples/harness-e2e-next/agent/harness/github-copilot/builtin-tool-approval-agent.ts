import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { githubCopilot } from '@ai-sdk/harness-github-copilot';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalGitHubCopilotHarnessAgent = new HarnessAgent({
  harness: githubCopilot,
  permissionMode: 'allow-edits',
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/github-copilot/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalGitHubCopilotHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalGitHubCopilotHarnessAgent.tools>
>;
