import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalFxHarnessAgent = new HarnessAgent({
  harness: fx,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: fx,
      sandboxId,
      abortSignal,
    }),
  builtinToolApprovalPolicy,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/fx/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalFxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalFxHarnessAgent.tools>
>;
