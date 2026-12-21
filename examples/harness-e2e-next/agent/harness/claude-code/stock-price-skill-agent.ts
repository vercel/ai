import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { stockPriceLookupSkill } from '@/lib/stock-price-skill';
import type { InferUITools, UIMessage } from 'ai';

export const stockPriceSkillClaudeCodeHarnessAgent = new HarnessAgent({
  harness: claudeCode,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: claudeCode,
      sandboxId,
      abortSignal,
    }),
  skills: [stockPriceLookupSkill],
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/claude-code/stock-price-skill',
      }),
    ],
  },
});

export type StockPriceSkillClaudeCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof stockPriceSkillClaudeCodeHarnessAgent.tools>
>;
