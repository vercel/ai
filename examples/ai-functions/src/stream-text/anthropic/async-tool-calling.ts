import { anthropic } from '@ai-sdk/anthropic';
import { isStepCount, streamText } from 'ai';
import { run } from '../../lib/run';
import { prompt, tools } from '../../tools/anthropic-async-tools';

run(async () => {
  const result = streamText({
    model: anthropic('claude-opus-5-5'),
    tools,
    prompt,
    stopWhen: isStepCount(10),
  });

  for await (const part of result.fullStream) {
    if (part.type === 'finish-step' && part.runningToolResults) {
      for (const call of part.runningToolResults) {
        console.log('Running:', call.toolName);
      }
    } else if (part.type === 'text-end') {
      console.log();
    } else if (part.type === 'tool-result') {
      console.log(part.toolName, part.output);
    } else if (part.type === 'text-delta') {
      process.stdout.write(part.text);
    }
  }
});
