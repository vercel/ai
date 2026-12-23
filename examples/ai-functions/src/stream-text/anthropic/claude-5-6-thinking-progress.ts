import { anthropic } from '@ai-sdk/anthropic';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: anthropic('claude-sonnet-5-6'),
    providerOptions: {
      anthropic: {
        thinking: { type: 'adaptive', display: 'titles' },
        includePings: true,
      },
    },
    prompt:
      'Plan a three-day walking tour of Kyoto with a rain alternative for each day.',
  });

  let estimatedTokens = 0;
  for await (const part of result.stream) {
    if (part.type === 'reasoning-start') {
      estimatedTokens = 0;
    } else if (part.type === 'reasoning-delta') {
      if (part.text) process.stdout.write(part.text);
      const increment = part.providerMetadata?.anthropic?.estimatedTokens;
      if (typeof increment === 'number') {
        estimatedTokens += increment;
        console.log(`Thinking (~${estimatedTokens} tokens)`);
      }
    } else if (part.type === 'text-delta') {
      process.stdout.write(part.text);
    }
  }
});
