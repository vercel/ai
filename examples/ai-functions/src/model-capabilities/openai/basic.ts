import { openaiModelCapabilities } from '@ai-sdk/openai';
import { run } from '../../lib/run';

run(async () => {
  const capabilities = openaiModelCapabilities('gpt-5.6');
  console.dir(capabilities, { depth: null });
});
