import {
  anthropic,
  type AnthropicLanguageModelOptions,
} from '@ai-sdk/anthropic';
import {
  ToolLoopAgent,
  isStepCount,
  tokenUsage,
  tool,
  type ModelMessage,
} from 'ai';
import fs from 'node:fs';
import { z } from 'zod/v4';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

const referenceContext = fs.readFileSync('data/error-message.txt', 'utf8');
const usage = tokenUsage();

const agent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  // Large enough (> 2k tokens) with ephemeral cacheControl so Anthropic writes
  // to the prompt cache on step 0 and hits the cache on later steps + turn 2:
  instructions: {
    role: 'system',
    content: [
      'Look up weather for Tokyo and London one at a time, then summarize.',
      'Reference notes (ignore unless asked):',
      referenceContext,
      referenceContext,
    ].join('\n\n'),
    providerOptions: {
      anthropic: {
        cacheControl: { type: 'ephemeral' },
      } satisfies AnthropicLanguageModelOptions,
    },
  },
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

  // Aggregate actual provider-reported token usage from every step:
  onStepEnd: usage.onStepEnd,
  prepareStep: ({ stepNumber }) => {
    print(`Before step ${stepNumber} — last step usage:`, {
      lastInputTokens: usage.last?.inputTokens ?? 0,
      lastCachedInputTokens: usage.last?.cachedInputTokens ?? 0,
      lastCacheWriteTokens: usage.last?.cacheWriteTokens ?? 0,
      cumulativeTotalTokens: usage.totals.totalTokens,
    });
  },
});

run(async () => {
  const turn1Messages: ModelMessage[] = [
    { role: 'user', content: 'Compare the weather in Tokyo and London.' },
  ];

  const turn1 = await agent.generate({ messages: turn1Messages });
  print('Turn 1 answer:', turn1.text);

  // Second turn: pass the full message history back and ask a follow-up.
  const turn2Messages: ModelMessage[] = [
    ...turn1Messages,
    ...turn1.response.messages,
    { role: 'user', content: 'Which city should I pack an umbrella for?' },
  ];

  const turn2 = await agent.generate({ messages: turn2Messages });
  print('Turn 2 answer:', turn2.text);

  print('Per-request token usage:', usage.records);
  print('Total token usage:', usage.totals);
});
