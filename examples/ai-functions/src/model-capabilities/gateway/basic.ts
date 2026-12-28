import { gatewayModelCapabilities } from '@ai-sdk/gateway';
import { run } from '../../lib/run';

run(async () => {
  const capabilities = gatewayModelCapabilities('openai/gpt-5.6-sol');
  console.dir(capabilities, { depth: null });
});
