import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import type { InferUITools, UIMessage } from 'ai';

export const recipeStructuredOutputFxHarnessAgent = new HarnessAgent({
  harness: fx,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: fx,
      sandboxId,
      abortSignal,
    }),
  output: recipeStructuredOutput,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/fx/recipe-structured-output',
      }),
    ],
  },
});

export type RecipeStructuredOutputFxHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof recipeStructuredOutputFxHarnessAgent.tools>
>;
