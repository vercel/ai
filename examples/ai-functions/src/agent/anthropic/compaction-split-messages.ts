import { anthropic } from '@ai-sdk/anthropic';
import {
  ToolLoopAgent,
  isStepCount,
  splitMessages,
  tool,
  type ModelMessage,
} from 'ai';
import { z } from 'zod/v4';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

const agent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  instructions:
    'You are a concise weather assistant. Use getWeather to look up any requested city.',
  stopWhen: isStepCount(4),
  tools: {
    getWeather: tool({
      description: 'Get current weather for a city.',
      inputSchema: z.object({ city: z.string() }),
      execute: async ({ city }) => ({
        city,
        temperatureC: city === 'Tokyo' ? 22 : city === 'London' ? 14 : 18,
      }),
    }),
  },

  // Zero-LLM sliding-window compaction:
  // Keeps the active user turn intact (`keepCurrentTurn: true`) and drops
  // earlier turns along atomic exchange boundaries so tool calls and tool
  // results are never split apart, and `recent` always starts with a `user`
  // message
  prepareStep: ({ messages, stepNumber }) => {
    const { system, custom, older, recent } = splitMessages({
      messages,
      keepRecentExchanges: 1,
      keepCurrentTurn: true,
    });

    print(`Step ${stepNumber} sliding window:`, {
      droppedCount: older.length,
      droppedRoles: older.map(m => m.role),
      keptCount: recent.length,
      keptRoles: recent.map(m => m.role),
    });

    console.log('older: ', older);
    console.log('recent: ', recent);
    console.log('system: ', system);
    console.log('custom: ', custom);

    if (older.length === 0) return;

    return {
      messages: [...system, ...custom, ...recent],
    };
  },
});

run(async () => {
  let history: ModelMessage[] = [];

  for (const prompt of [
    'What is the weather in Tokyo?',
    'What is the weather in London?',
    'What is the weather in NYC?',
  ]) {
    print(`\n--- Turn: ${prompt} ---`, '');
    history = [...history, { role: 'user', content: prompt }];

    const result = await agent.generate({ messages: history });
    print('Answer:', result.text);

    // Keep full history across turns so `prepareStep` demonstrates dropping
    // earlier completed turns (with their tool exchanges) on the next turn.
    history = [...history, ...result.responseMessages];
  }
});
