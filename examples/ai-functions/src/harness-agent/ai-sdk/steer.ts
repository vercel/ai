import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { tool } from 'ai';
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
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
    tools: { weather },
  });

  const sandboxSession = await createVercelNetworkSandboxSession({
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
  });
  let steered = false;

  try {
    const session = await agent.createSession({ sandboxSession });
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
    await sandboxSession.destroy();
  }
});
