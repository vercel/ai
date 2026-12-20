import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { getUserNameTool } from '@/lib/tools/get-user-name-tool';
import type { InferUITools, UIMessage } from 'ai';

const harness = createAiSdk({
  tools: createAiSdkBuiltinTools({ toolSearch: true }),
});

export const aiSdkHarnessAgent = new HarnessAgent({
  harness,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness,
      sandboxId,
      abortSignal,
    }),
  tools: { getUserName: getUserNameTool },
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({ dir: '.harness-observability/ai-sdk/basic' }),
    ],
  },
});

export type AiSdkHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof aiSdkHarnessAgent.tools>
>;
