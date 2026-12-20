import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

export const stockPriceSkillFxHarnessAgent = new HarnessAgent({
  harness: fx,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: fx,
      sandboxId,
      abortSignal,
    }),
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/fx/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillFxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillFxHarnessAgent.tools>
>;
