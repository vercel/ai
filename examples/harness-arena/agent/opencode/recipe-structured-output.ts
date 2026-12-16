import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { openCode } from '@ai-sdk/harness-opencode';

export const agent = new HarnessAgent({
  id: 'opencode-recipe-structured-output',
  telemetry: { functionId: 'opencode-recipe-structured-output' },
  harness: openCode,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: openCode }),
  output: recipeStructuredOutput,
});
