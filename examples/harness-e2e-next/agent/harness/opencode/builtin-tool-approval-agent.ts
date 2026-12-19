import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalOpenCodeHarnessAgent = new HarnessAgent({
  harness: openCode,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: openCode,
      sandboxId,
      abortSignal,
    }),
  builtinToolApprovalPolicy,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/opencode/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalOpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalOpenCodeHarnessAgent.tools>
>;
