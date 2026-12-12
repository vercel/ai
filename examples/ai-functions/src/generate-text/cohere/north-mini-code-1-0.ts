import { cohere } from '@ai-sdk/cohere';
import { generateText, isStepCount } from 'ai';
import { run } from '../../lib/run';
import { weatherTool } from '../../tools/weather-tool';

run(async () => {
  const result = await generateText({
    model: cohere('north-mini-code-1.0'),
    reasoning: 'low',
    tools: { weather: weatherTool },
    stopWhen: isStepCount(3),
    prompt: 'What is the weather in San Francisco?',
  });

  console.log('Tool calls:', JSON.stringify(result.steps[0].toolCalls));
  console.log('Tool results:', JSON.stringify(result.steps[0].toolResults));
  console.log();

  console.log('Text:');
  console.log(result.text);
  console.log();

  console.log('Token usage:', result.usage);
  console.log('Finish reason:', result.finishReason);
});
