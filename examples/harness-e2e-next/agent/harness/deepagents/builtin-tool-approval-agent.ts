import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { deepAgents } from '@ai-sdk/harness-deepagents';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalDeepAgentsHarnessAgent = new HarnessAgent({
  harness: deepAgents,
  permissionMode: 'allow-edits',
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/deepagents/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalDeepAgentsHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalDeepAgentsHarnessAgent.tools>
>;
