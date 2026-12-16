import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createCodex } from '@ai-sdk/harness-codex';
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
      const temps: Record<string, number> = {
        Paris: 12,
        Tokyo: 18,
        Reykjavik: 3,
      };
      return { city, celsius: temps[city] ?? 20 };
    },
  });

  const inactiveTools = ['shell', 'apply_patch'] as const;
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createCodex(),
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
    inactiveTools: [...inactiveTools],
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
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt:
        'Use the `weather` tool for Paris, then read README.md and summarize both results in one sentence.',
    });

    const deniedToolCallIds = new Set<string>();
    await printFullStream({
      result,
      onToolApprovalResponse: response => {
        if (!response.approved) {
          deniedToolCallIds.add(response.toolCall.toolCallId);
        }
      },
    });
    const toolCalls = await result.toolCalls;
    if (!toolCalls.some(call => call.toolName === 'weather')) {
      throw new Error('Expected `weather` tool to be called.');
    }
    const disallowedCall = toolCalls.find(
      call =>
        (inactiveTools as ReadonlyArray<string>).includes(call.toolName) &&
        !deniedToolCallIds.has(call.toolCallId),
    );
    if (disallowedCall != null) {
      throw new Error(
        `Call to inactive tool was not denied: ${disallowedCall.toolName}`,
      );
    }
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
