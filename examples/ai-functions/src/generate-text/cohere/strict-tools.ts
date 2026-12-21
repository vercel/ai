import { cohere, type CohereLanguageModelChatOptions } from '@ai-sdk/cohere';
import { generateText } from 'ai';
import { run } from '../../lib/run';
import { weatherTool } from '../../tools/weather-tool';

run(async () => {
  const result = await generateText({
    model: cohere('command-a-03-2025'),
    tools: { weather: weatherTool },
    prompt: 'What is the weather in San Francisco?',
    providerOptions: {
      cohere: { strictTools: true } satisfies CohereLanguageModelChatOptions,
    },
  });

  console.log('Tool calls:', JSON.stringify(result.toolCalls));
  console.log('Tool results:', JSON.stringify(result.toolResults));
});
