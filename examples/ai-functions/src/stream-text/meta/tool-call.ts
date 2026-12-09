import { meta, type MetaLanguageModelResponsesOptions } from '@ai-sdk/meta';
import { isStepCount, streamText, tool } from 'ai';
import { z } from 'zod';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
    model: meta('muse-ember-1.1'),
    reasoning: 'low',
    tools: {
      weather: tool({
        description: 'Get the weather in a location',
        inputSchema: z.object({
          location: z.string().describe('The location to get the weather for'),
        }),
        execute: async ({ location }) => ({
          location,
          temperature: 72 + Math.floor(Math.random() * 21) - 10,
        }),
      }),
    },
    stopWhen: isStepCount(5),
    prompt:
      'Say what you are about to do, then check the weather in San Francisco and in New York with the weather tool, and compare them.',
    providerOptions: {
      meta: {
        safetyIdentifier: 'ai-sdk-example',
      } satisfies MetaLanguageModelResponsesOptions,
    },
  });

  for await (const part of result.fullStream) {
    switch (part.type) {
      case 'tool-call':
      case 'tool-result':
        console.log(part);
        break;
      case 'text-delta':
        process.stdout.write(part.text);
        break;
    }
  }

  console.log();
  console.log('Token usage:', await result.usage);
  console.log('Finish reason:', await result.finishReason);
});
