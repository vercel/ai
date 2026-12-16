import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { grokBuild } from '@ai-sdk/harness-grok-build';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalGrokBuildHarnessAgent = new HarnessAgent({
  harness: grokBuild,
  permissionMode: 'allow-edits',
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/grok-build/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalGrokBuildHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalGrokBuildHarnessAgent.tools>
>;
