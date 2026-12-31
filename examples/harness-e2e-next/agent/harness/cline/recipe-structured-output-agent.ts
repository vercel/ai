import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { cline } from '@ai-sdk/harness-cline';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import type { InferUITools, UIMessage } from 'ai';

export const recipeStructuredOutputClineHarnessAgent = new HarnessAgent({
  harness: cline,
  output: recipeStructuredOutput,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/cline/recipe-structured-output',
      }),
    ],
  },
});

export type RecipeStructuredOutputClineHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof recipeStructuredOutputClineHarnessAgent.tools>
>;
