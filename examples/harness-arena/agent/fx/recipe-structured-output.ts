import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { fx } from '@ai-sdk/harness-fx-v2';

export const agent = new HarnessAgent({
  id: 'fx-recipe-structured-output',
  telemetry: { functionId: 'fx-recipe-structured-output' },
  harness: fx,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  output: recipeStructuredOutput,
});
