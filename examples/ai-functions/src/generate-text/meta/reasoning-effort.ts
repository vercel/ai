import { meta, type MetaLanguageModelResponsesOptions } from '@ai-sdk/meta';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: meta('muse-spark-1.3'),
    prompt: 'How many prime numbers are there between 100 and 200?',
    providerOptions: {
      meta: {
        reasoningEffort: 'max',
        reasoningSummary: 'auto',
      } satisfies MetaLanguageModelResponsesOptions,
    },
  });

  console.log('Reasoning summary:', result.finalStep.reasoningText);
  console.log();
  console.log(result.text);
  console.log();
  console.log('Token usage:', result.usage);
});
