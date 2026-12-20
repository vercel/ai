import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { builtinToolApprovalPolicy } from '@/lib/builtin-tool-approval-policy';
import type { InferUITools, UIMessage } from 'ai';

const harness = createAiSdk({
  tools: createAiSdkBuiltinTools({ toolSearch: true }),
});

export const builtinToolApprovalAiSdkHarnessAgent = new HarnessAgent({
  harness,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness,
      sandboxId,
      abortSignal,
    }),
  builtinToolApprovalPolicy,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/ai-sdk/builtin-tool-approval',
      }),
    ],
  },
});

export type BuiltinToolApprovalAiSdkHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof builtinToolApprovalAiSdkHarnessAgent.tools>
>;
