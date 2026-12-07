import { anthropic } from '@ai-sdk/anthropic';
import { ToolLoopAgent, isStepCount, tokenUsage, tool } from 'ai';
import { z } from 'zod/v4';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

const usage = tokenUsage();

const agent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  instructions:
    'Look up weather for Tokyo and London one at a time, then summarize.',
  stopWhen: isStepCount(5),
  tools: {
    getWeather: tool({
      description: 'Get weather for a city.',
      inputSchema: z.object({ city: z.string() }),
      execute: async ({ city }) => ({
        city,
        forecast: city === 'Tokyo' ? '22C, sunny' : '14C, light rain',
      }),
    }),
  },

  // Record actual provider token usage for every step:
  onStepStart: usage.onStepStart,
  onStepEnd: usage.onStepEnd,
  prepareStep: ({ messages, stepNumber }) => {
    // Measure expected next-request input tokens anchored to real provider usage:
    const measurement = usage.measure(messages);
    print(`Step ${stepNumber} token measurement:`, measurement);
  },
});

run(async () => {
  const result = await agent.generate({
    prompt: 'Compare the weather in Tokyo and London.',
  });

  print('Final answer:', result.text);
  print('Per-request token usage:', usage.records);
  print('Total token usage:', usage.totals);
});
