import type { GatewayProviderOptions } from '@ai-sdk/gateway';
import { generateText } from 'ai';
import { setTimeout } from 'node:timers/promises';
import { run } from '../../lib/run';

const stablePrefix =
  'A support ticket must include the account ID, incident time, observed behavior, expected behavior, and attempted mitigations. '.repeat(
    400,
  );

async function generateWithCachedPrefix(question: string) {
  return generateText({
    model: 'anthropic/claude-haiku-4.5',
    maxOutputTokens: 80,
    system: stablePrefix,
    prompt: question,
    providerOptions: {
      gateway: {
        caching: 'auto',
      } satisfies GatewayProviderOptions,
    },
  });
}

run(async () => {
  const firstResult = await generateWithCachedPrefix(
    'Summarize the required ticket fields.',
  );

  console.log('First response:', firstResult.text);
  console.log('First usage:', firstResult.usage);
  console.log();

  await setTimeout(1000);

  const secondResult = await generateWithCachedPrefix(
    'Which required field describes troubleshooting already performed?',
  );

  console.log('Second response:', secondResult.text);
  console.log('Second usage:', secondResult.usage);
  console.log();
  console.log(
    'Cache writes:',
    firstResult.usage.inputTokenDetails.cacheWriteTokens,
  );
  console.log(
    'Cache reads:',
    secondResult.usage.inputTokenDetails.cacheReadTokens,
  );
});
