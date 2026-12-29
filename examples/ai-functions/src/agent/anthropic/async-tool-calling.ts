import { anthropic } from '@ai-sdk/anthropic';
import { ToolLoopAgent } from 'ai';
import { run } from '../../lib/run';
import { prompt, tools } from '../../tools/anthropic-async-tools';

run(async () => {
  const agent = new ToolLoopAgent({
    model: anthropic('claude-opus-5-5'),
    tools,
  });

  const result = await agent.generate({ prompt });
  console.log(result.text);
});
