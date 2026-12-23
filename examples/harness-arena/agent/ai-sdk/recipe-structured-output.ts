import { recipeStructuredOutput } from '@/lib/recipe-structured-output';
import { createGetSandboxSession } from '@/lib/sandbox';
import { getWorld } from '@/lib/world';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';

const harness = createAiSdk({
  tools: createAiSdkBuiltinTools(),
});

export const agent = new HarnessAgent({
  id: 'ai-sdk-recipe-structured-output',
  telemetry: { functionId: 'ai-sdk-recipe-structured-output' },
  harness,
  model: 'anthropic/claude-sonnet-5.5',
  world: getWorld(),
  getSandboxSession: createGetSandboxSession({ harness }),
  output: recipeStructuredOutput,
});
