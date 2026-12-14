import { anthropicModelCapabilities } from '@ai-sdk/anthropic';
import { run } from '../../lib/run';

run(async () => {
  const capabilities = anthropicModelCapabilities('claude-sonnet-5-5');
  console.dir(capabilities, { depth: null });

  console.log(
    'Adaptive thinking:',
    capabilities?.endpoints.messages.capabilities.reasoning.adaptive,
  );
  console.log(
    'Thinking option:',
    capabilities?.endpoints.messages.providerOptions.thinking,
  );
});
