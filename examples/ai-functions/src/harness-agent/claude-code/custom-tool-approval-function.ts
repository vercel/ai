import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { getHarnessAgentAuth } from '../_auth';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  tool,
  type ToolApprovalRequestOutput,
} from 'ai';
import { z } from 'zod';
import { createToolApprovalResponseMessages } from '../../lib/harness-tool-approval';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const executedCities: string[] = [];
  const weather = tool({
    description: 'Get the current temperature for a city.',
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }: { city: string }) => {
      executedCities.push(city);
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
    harness: createClaudeCode(),
    tools: { weather },
    toolApproval: {
      weather: ({ city }) =>
        city === 'Paris'
          ? { type: 'approved', reason: 'Paris is on the allowlist.' }
          : {
              type: 'user-approval',
              reason: `${city} is not on the allowlist.`,
            },
    },
    getSandboxSession: async ({ sandboxId, abortSignal }) => {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId,
        abortSignal,
      });
      await sandbox.resume({ abortSignal });
      return sandbox;
    },
  });
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const first = await agent.stream({
      session,
      prompt:
        'What is the weather in Paris and in Reykjavik? Call the `weather` tool once per city, then summarize in one sentence.',
    });
    let approval: ToolApprovalRequestOutput<any> | undefined;
    await printFullStream({
      result: first,
      onToolApproval: toolApproval => {
        if (!toolApproval.isAutomatic) approval ??= toolApproval;
      },
    });
    if (
      approval == null ||
      (approval.toolCall.input as { city?: string }).city !== 'Reykjavik'
    ) {
      throw new Error('Expected a user approval request for Reykjavik.');
    }
    if (executedCities.includes('Reykjavik')) {
      throw new Error('The weather tool ran for Reykjavik before approval.');
    }

    const second = await agent.stream({
      session,
      messages: createToolApprovalResponseMessages({
        approval,
        approved: true,
      }),
    });
    await printFullStream({ result: second });
    if (
      executedCities.filter(city => city === 'Paris').length !== 1 ||
      executedCities.filter(city => city === 'Reykjavik').length !== 1
    ) {
      throw new Error(
        `Expected one weather execution per city, received ${executedCities.join(', ')}.`,
      );
    }
    console.log('executedCities:', executedCities);
    console.log('finishReason:', await second.finishReason);
  } finally {
    if (
      session != null &&
      'destroy' in session &&
      typeof session.destroy === 'function'
    )
      await session.destroy();
    await sandbox.delete();
  }
});
