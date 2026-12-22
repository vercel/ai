import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { cursor } from '@ai-sdk/harness-cursor';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

export const stockPriceSkillCursorHarnessAgent = new HarnessAgent({
  harness: cursor,
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/cursor/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillCursorHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillCursorHarnessAgent.tools>
>;
