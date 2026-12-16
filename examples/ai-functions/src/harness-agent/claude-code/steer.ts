import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const weather = tool({
    description: 'Get the current temperature for a city.',
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }: { city: string }) => {
      await new Promise(resolve => setTimeout(resolve, 1_000));

      const temperatures: Record<string, number> = {
        Paris: 12,
        'Paris, Texas': 27,
      };

      return { city, celsius: temperatures[city] ?? 20 };
    },
  });

  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createClaudeCode(),
    getSandboxSession: async ({ sandboxId, abortSignal }) => {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId,
        abortSignal,
      });
      await sandbox.resume({ abortSignal });
      return sandbox;
    },
    tools: { weather },
  });

  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let steered = false;

  try {
    const session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt:
        'What is the weather in Paris? Use the `weather` tool, then summarize the result in one sentence.',
    });

    await printFullStream({
      result,
      onToolCall: async toolCall => {
        if (toolCall.toolName !== 'weather' || steered) return;

        steered = true;
        console.log('\nSTEER: Actually, I meant Paris, Texas.');
        await agent.steer({
          session,
          prompt: 'Actually, I meant Paris, Texas.',
        });
      },
    });

    if (!steered) {
      throw new Error('Expected the weather tool call to trigger steering.');
    }
  } finally {
    await sandbox.delete();
  }
});
