import { anthropic } from '@ai-sdk/anthropic';
import { ToolLoopAgent, isStepCount, mapToolResults, tool } from 'ai';
import { z } from 'zod/v4';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

const MAX_OLD_OUTPUT_CHARS = 200;

const agent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  instructions:
    'Read logs for service-a and service-b one at a time, then summarize the errors.',
  stopWhen: isStepCount(6),
  tools: {
    readLogs: tool({
      description: 'Read verbose logs for a service.',
      inputSchema: z.object({ service: z.string() }),
      execute: async ({ service }) =>
        `[${service}] ERROR: db connection timeout\n${`[${service}] DEBUG: heartbeat ok\n`.repeat(60)}`,
    }),
  },

  // Truncate oversized tool outputs older than the latest tool exchange while
  // keeping the tool-call / tool-result structure intact:
  prepareStep: ({ messages }) => ({
    messages: mapToolResults(messages, ({ output, exchangesFromEnd }) => {
      if (
        exchangesFromEnd > 0 &&
        output.type === 'text' &&
        output.value.length > MAX_OLD_OUTPUT_CHARS
      ) {
        return {
          type: 'text',
          value: `${output.value.slice(0, MAX_OLD_OUTPUT_CHARS)}\n...[truncated]`,
        };
      }
    }),
  }),
});

run(async () => {
  const result = await agent.generate({
    prompt: 'Inspect service-a and service-b logs and report the errors.',
  });

  print('Final answer:', result.text);
});
