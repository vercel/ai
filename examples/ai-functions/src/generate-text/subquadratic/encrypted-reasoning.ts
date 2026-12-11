import { subquadratic } from '@ai-sdk/subquadratic';
import { generateText, type ModelMessage } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const model = subquadratic('subq-savant-1.4');
  const messages: ModelMessage[] = [
    {
      role: 'user',
      content:
        'Silently choose a random 6-digit secret number in your private reasoning. Do not write it in your reply. Reply with only the word: ready',
    },
  ];

  const first = await generateText({ model, messages });
  console.log('Turn 1:', first.text);
  console.log(
    'Turn 1 reasoning tokens:',
    first.usage.outputTokenDetails.reasoningTokens,
  );
  console.log(
    'Encrypted reasoning:',
    first.reasoning.map(part => part.providerMetadata?.subquadratic),
  );

  // Sending the response messages back returns the encrypted trace to SubQ,
  // which decrypts it so the model can recall its earlier reasoning.
  messages.push(...first.response.messages, {
    role: 'user',
    content:
      'What was the secret number you chose? Reply with only the number.',
  });

  const second = await generateText({ model, messages });
  console.log('Turn 2:', second.text);
  console.log('Turn 2 input tokens:', second.usage.inputTokens);
});
