import { meta, type MetaLanguageModelResponsesOptions } from '@ai-sdk/meta';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: meta('muse-spark-1.3'),
    prompt: 'What happened in San Francisco last week?',
    tools: {
      web_search: meta.tools.webSearch({
        searchContextSize: 'medium',
        userLocation: {
          type: 'approximate',
          city: 'San Francisco',
          region: 'California',
        },
      }),
    },
    providerOptions: {
      meta: {
        safetyIdentifier: 'ai-sdk-example',
      } satisfies MetaLanguageModelResponsesOptions,
    },
  });

  console.log(result.text);
  console.log();
  console.log('Sources:', result.sources);
  console.log('Token usage:', result.usage);
});
