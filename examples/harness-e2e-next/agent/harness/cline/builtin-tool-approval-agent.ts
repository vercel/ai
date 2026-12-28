import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { cline } from '@ai-sdk/harness-cline';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalClineHarnessAgent = new HarnessAgent({
  harness: cline,
  permissionMode: 'allow-edits',
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/cline/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalClineHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalClineHarnessAgent.tools>
>;
