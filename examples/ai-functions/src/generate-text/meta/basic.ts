import { meta, type MetaLanguageModelResponsesOptions } from '@ai-sdk/meta';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const { text, finalStep, usage, finishReason } = await generateText({
    model: meta('muse-spark-1.3'),
    prompt: 'What is notable about Sonoran food? Answer in a few sentences.',
    providerOptions: {
      meta: {
        // Meta requires an end-user identifier for some accounts.
        safetyIdentifier: 'ai-sdk-example',
      } satisfies MetaLanguageModelResponsesOptions,
    },
  });

  console.log('Reasoning summary:', finalStep.reasoningText);
  console.log();
  console.log(text);
  console.log();
  console.log('Token usage:', usage);
  console.log('Finish reason:', finishReason);
});
