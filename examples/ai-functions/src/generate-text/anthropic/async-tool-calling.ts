import { anthropic } from '@ai-sdk/anthropic';
import { generateText, isStepCount } from 'ai';
import { run } from '../../lib/run';
import { prompt, tools } from '../../tools/anthropic-async-tools';

run(async () => {
  const result = await generateText({
    model: anthropic('claude-opus-5-5'),
    tools,
    prompt,
    stopWhen: isStepCount(10),
  });

  for (const part of result.content) {
    console.dir(part, { depth: null });
  }
});
