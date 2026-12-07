import { anthropic } from '@ai-sdk/anthropic';
import { ToolLoopAgent, isStepCount, splitMessages, tool } from 'ai';
import { z } from 'zod/v4';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

const agent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  instructions:
    'Look up weather for Tokyo, London, and NYC one at a time, then compare them.',
  stopWhen: isStepCount(6),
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

  // Sliding window that keeps only the most recent 2 atomic exchanges without
  // ever tearing apart an assistant `tool-call` from its `tool-result`:
  prepareStep: ({ messages, stepNumber }) => {
    const { system, custom, older, recent } = splitMessages({
      messages,
      keepRecentExchanges: 2,
      keepCurrentTurn: false,
    });

    print(`Step ${stepNumber} split:`, {
      older: older.length,
      recent: recent.length,
    });

    if (older.length === 0) return;

    return {
      messages: [...system, ...custom, ...recent],
    };
  },
});

run(async () => {
  const result = await agent.generate({
    prompt: 'Check weather for Tokyo, London, and NYC and summarize.',
  });

  print('Final answer:', result.text);
});
