import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { getSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex-v2';

export const agent = new HarnessAgent({
  id: 'codex-recipe-structured-output',
  telemetry: { functionId: 'codex-recipe-structured-output' },
  harness: codex,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession,
  output: recipeStructuredOutput,
});
