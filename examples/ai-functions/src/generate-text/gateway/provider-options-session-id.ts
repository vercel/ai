import type { GatewayProviderOptions } from '@ai-sdk/gateway';
import { generateText } from 'ai';
import { randomUUID } from 'node:crypto';
import { run } from '../../lib/run';

// Applications should use one session ID for every request in a conversation,
// agent run, or workflow.
const sessionId = `sess_${randomUUID()}`;

async function generateInSession(prompt: string) {
  return generateText({
    model: 'anthropic/claude-haiku-4.5',
    prompt,
    providerOptions: {
      gateway: {
        sessionId,
      } satisfies GatewayProviderOptions,
    },
  });
}

run(async () => {
  const firstResult = await generateInSession(
    'Invent a new holiday in one sentence.',
  );

  console.log('First response:', firstResult.text);
  console.log(
    'First routing:',
    JSON.stringify(firstResult.providerMetadata?.gateway?.routing, null, 2),
  );
  console.log();

  const secondResult = await generateInSession(
    'Invent a tradition for a new holiday in one sentence.',
  );

  // The second request reports the pinned provider under `affinity`.
  console.log('Second response:', secondResult.text);
  console.log(
    'Second routing:',
    JSON.stringify(secondResult.providerMetadata?.gateway?.routing, null, 2),
  );
});
