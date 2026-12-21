import { anthropic } from '@ai-sdk/anthropic';
import { generateText, tool } from 'ai';
import { z } from 'zod/v4';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: anthropic('claude-sonnet-5-6'),
    prompt: 'Use the quote tool to price three tickets.',
    tools: {
      quote: tool({
        strict: true,
        // Claude sees the bounds in the description. Zod enforces them before execution.
        inputSchema: z.object({ quantity: z.number().int().min(1).max(10) }),
        execute: async ({ quantity }) => ({ totalUSD: quantity * 15 }),
      }),
    },
  });

  console.log(result.warnings);
  console.log(result.toolResults);
});
