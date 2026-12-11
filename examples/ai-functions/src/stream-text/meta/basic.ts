import { meta, type MetaLanguageModelResponsesOptions } from '@ai-sdk/meta';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: meta('muse-spark-1.3'),
    prompt: 'Invent a new holiday and describe its traditions.',
    providerOptions: {
      meta: {
        // Meta requires an end-user identifier for some accounts.
        safetyIdentifier: 'ai-sdk-example',
      } satisfies MetaLanguageModelResponsesOptions,
    },
  });

  for await (const textPart of result.textStream) {
    process.stdout.write(textPart);
  }

  console.log();
  console.log('Token usage:', await result.usage);
  console.log('Finish reason:', await result.finishReason);
});
