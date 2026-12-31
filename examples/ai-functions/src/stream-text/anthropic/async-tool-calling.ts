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
    console.dir(part, { depth: null });
  }
});
