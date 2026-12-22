import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { cursor } from '@ai-sdk/harness-cursor';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalCursorHarnessAgent = new HarnessAgent({
  harness: cursor,
  permissionMode: 'allow-edits',
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/cursor/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalCursorHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalCursorHarnessAgent.tools>
>;
