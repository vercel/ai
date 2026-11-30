import {
  subquadratic,
  type SubquadraticLanguageModelChatOptions,
} from '@ai-sdk/subquadratic';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: subquadratic('subq-savant-1.4'),
    prompt: 'How many prime numbers are there between 100 and 200?',
    providerOptions: {
      subquadratic: {
        reasoningEffort: 'max',
      } satisfies SubquadraticLanguageModelChatOptions,
    },
  });

  console.log(result.text);
  console.log();
  console.log('Token usage:', result.usage);
});
