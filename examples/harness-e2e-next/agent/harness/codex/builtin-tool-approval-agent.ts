import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalCodexHarnessAgent = new HarnessAgent({
  harness: codex,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: codex,
      sandboxId,
      abortSignal,
    }),
  builtinToolApprovalPolicy,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/codex/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalCodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalCodexHarnessAgent.tools>
>;
