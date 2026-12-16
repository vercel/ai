import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import type { InferUITools, UIMessage } from 'ai';

export const builtinToolApprovalClaudeCodeHarnessAgent = new HarnessAgent({
  harness: claudeCode,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: claudeCode,
      sandboxId,
      abortSignal,
    }),
  builtinToolApprovalPolicy,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/claude-code/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalClaudeCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalClaudeCodeHarnessAgent.tools>
>;
