import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import type { InferUITools, UIMessage } from 'ai';

export const recipeStructuredOutputOpenCodeHarnessAgent = new HarnessAgent({
  harness: openCode,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: openCode,
      sandboxId,
      abortSignal,
    }),
  output: recipeStructuredOutput,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/opencode/recipe-structured-output',
      }),
    ],
  },
});

export type RecipeStructuredOutputOpenCodeHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof recipeStructuredOutputOpenCodeHarnessAgent.tools>
>;
