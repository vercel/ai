import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { pi } from '@ai-sdk/harness-pi';

export const agent = new HarnessAgent({
  id: 'pi-recipe-structured-output',
  telemetry: { functionId: 'pi-recipe-structured-output' },
  harness: pi,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: pi }),
  output: recipeStructuredOutput,
});
