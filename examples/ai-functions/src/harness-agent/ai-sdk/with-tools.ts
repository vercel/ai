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
      const temps: Record<string, number> = {
        Paris: 12,
        Tokyo: 18,
        Reykjavik: 3,
      };
      return { city, celsius: temps[city] ?? 20 };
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
  try {
    const session = await agent.createSession({ sandboxSession });
    const result = await agent.stream({
      session,
      prompt:
        'What is the weather in Paris and Reykjavik? Use the `weather` tool, then summarize in one sentence.',
    });

    const calledToolNames = new Set<string>();
    await printFullStream({
      result,
      onToolCall: toolCall => {
        calledToolNames.add(toolCall.toolName);
      },
    });

    const missingToolNames = ['weather'].filter(
      toolName => !calledToolNames.has(toolName),
    );
    if (missingToolNames.length > 0) {
      throw new Error(`Tools not called: ${missingToolNames.join(', ')}`);
    }

    console.log('steps:', (await result.steps).length);
  } finally {
    await sandboxSession.destroy();
  }
});
