import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

const harness = createAiSdk({
  tools: createAiSdkBuiltinTools({ toolSearch: true }),
});

export const stockPriceSkillAiSdkHarnessAgent = new HarnessAgent({
  harness,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness,
      sandboxId,
      abortSignal,
    }),
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/ai-sdk/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillAiSdkHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillAiSdkHarnessAgent.tools>
>;
