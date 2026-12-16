import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import type { InferUITools, UIMessage } from 'ai';

export const recipeStructuredOutputPiHarnessAgent = new HarnessAgent({
  harness: pi,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: pi,
      sandboxId,
      abortSignal,
    }),
  output: recipeStructuredOutput,
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({
        dir: '.harness-observability/pi/recipe-structured-output',
      }),
    ],
  },
});

export type RecipeStructuredOutputPiHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof recipeStructuredOutputPiHarnessAgent.tools>
>;
