import { cohere, type CohereLanguageModelOptions } from '@ai-sdk/cohere';
import { stepCountIs, streamText } from 'ai';
import { run } from '../../lib/run';
import { weatherTool } from '../../tools/weather-tool';

run(async () => {
  const result = streamText({
    model: cohere('command-a-plus-05-2026'),
    providerOptions: {
      cohere: {
        thinking: { type: 'enabled', tokenBudget: 1000 },
      } satisfies CohereLanguageModelOptions,
    },
    tools: { weather: weatherTool },
    stopWhen: stepCountIs(3),
    prompt: 'What is the weather in San Francisco?',
  });

  for await (const part of result.fullStream) {
    switch (part.type) {
      case 'reasoning-delta': {
        process.stdout.write(part.text);
        break;
      }

      case 'text-delta': {
        process.stdout.write(part.text);
        break;
      }

      case 'tool-call': {
        console.log(
          `\nTool call: ${part.toolName} ${JSON.stringify(part.input)}`,
        );
        break;
      }

      case 'tool-result': {
        console.log(`Tool result: ${JSON.stringify(part.output)}\n`);
        break;
      }
    }
  }

  console.log();
  console.log('Token usage:', await result.usage);
  console.log('Finish reason:', await result.finishReason);
});
