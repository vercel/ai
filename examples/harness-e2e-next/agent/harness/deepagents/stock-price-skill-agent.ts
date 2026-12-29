import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { deepAgents } from '@ai-sdk/harness-deepagents';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

export const stockPriceSkillDeepAgentsHarnessAgent = new HarnessAgent({
  harness: deepAgents,
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/deepagents/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillDeepAgentsHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillDeepAgentsHarnessAgent.tools>
>;
