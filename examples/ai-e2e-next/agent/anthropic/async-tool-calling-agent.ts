import { anthropic, type AnthropicToolOptions } from '@ai-sdk/anthropic';
import { tool, ToolLoopAgent, type InferAgentUIMessage } from 'ai';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

export const anthropicAsyncToolCallingAgent = new ToolLoopAgent({
  model: anthropic('claude-opus-5-5'),
  tools: {
    run_tests: tool({
      description: 'Run the test suite for a package. This may take a while.',
      inputSchema: z.object({ package: z.enum(['api', 'web']) }),
      providerOptions: {
        anthropic: { async: true } satisfies AnthropicToolOptions,
      },
      execute: async ({ package: name }, { abortSignal }) => {
        // Simulate a slow test suite while Claude continues working.
        await delay(10_000, undefined, { signal: abortSignal });
        return name === 'api'
          ? 'api: 227 passed, 1 failed (test_login)'
          : 'web: 142 passed, 0 failed';
      },
    }),
    list_packages: tool({
      description: 'List the packages in the repository.',
      inputSchema: z.object({}),
      execute: () => ['api', 'web'],
    }),
    wait: anthropic.tools.wait_20261101({ maxWaitSeconds: 600 }),
  },
});

export type AnthropicAsyncToolCallingMessage = InferAgentUIMessage<
  typeof anthropicAsyncToolCallingAgent
>;
