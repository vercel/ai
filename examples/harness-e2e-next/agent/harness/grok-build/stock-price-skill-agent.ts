import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { grokBuild } from '@ai-sdk/harness-grok-build';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

export const stockPriceSkillGrokBuildHarnessAgent = new HarnessAgent({
  harness: grokBuild,
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/grok-build/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillGrokBuildHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillGrokBuildHarnessAgent.tools>
>;
