import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';

export const agent = new HarnessAgent({
  id: 'codex-recipe-structured-output',
  telemetry: { functionId: 'codex-recipe-structured-output' },
  harness: codex,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness: codex }),
  output: recipeStructuredOutput,
});
