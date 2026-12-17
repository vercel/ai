import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import type { InferUITools, UIMessage } from 'ai';

export const recipeStructuredOutputClaudeCodeHarnessAgent = new HarnessAgent({
  harness: claudeCode,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: claudeCode,
      sandboxId,
      abortSignal,
    }),
  output: recipeStructuredOutput,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/claude-code/recipe-structured-output',
      }),
    ],
  },
});

export type RecipeStructuredOutputClaudeCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof recipeStructuredOutputClaudeCodeHarnessAgent.tools>
>;
