import { anthropic, type AnthropicToolOptions } from '@ai-sdk/anthropic';
import { tool } from 'ai';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

export const tools = {
  run_tests: tool({
    description: 'Run a package test suite. A run takes minutes.',
    inputSchema: z.object({ package: z.string() }),
    providerOptions: {
      anthropic: { async: true } satisfies AnthropicToolOptions,
    },
    execute: async ({ package: name }, { abortSignal }) => {
      // Simulate a slow, cancellable test run.
      await delay(10_000, undefined, { signal: abortSignal });
      return `${name}: 227 passed, 1 failed (test_login)`;
    },
  }),
  list_packages: tool({
    description: 'List the packages in the repository.',
    inputSchema: z.object({}),
    execute: () => ['api', 'web'],
  }),
  wait: anthropic.tools.wait_20261101({ maxWaitSeconds: 600 }),
};

export const prompt =
  'Run the tests of the api package and tell me what failed. While they run, list the packages.';
