import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { githubCopilot } from '@ai-sdk/harness-github-copilot';
import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import type { InferUITools, UIMessage } from 'ai';

export const recipeStructuredOutputGitHubCopilotHarnessAgent = new HarnessAgent(
  {
    harness: githubCopilot,
    output: recipeStructuredOutput,
    telemetry: {
      integrations: [
        createTraceTreeReporter(),
        createFileReporter({
          dir: '.harness-observability/github-copilot/recipe-structured-output',
        }),
      ],
    },
  },
);

export type RecipeStructuredOutputGitHubCopilotHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof recipeStructuredOutputGitHubCopilotHarnessAgent.tools>
>;
