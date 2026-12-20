import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

export const stockPriceSkillPiHarnessAgent = new HarnessAgent({
  harness: pi,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: pi,
      sandboxId,
      abortSignal,
    }),
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/pi/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillPiHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillPiHarnessAgent.tools>
>;
