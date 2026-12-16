import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { tool, experimental_createSandbox } from 'ai';
import { z } from 'zod';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const cline = createCline();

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
    harness: cline,
    tools: { weather },
    inactiveTools: ['read', 'bash', 'grep', 'glob', 'ls'],
  });

  let exitCode = 0;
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
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt:
        'Use the `weather` tool for Paris, then read README.md and summarize both results in one sentence.',
    });

    await printFullStream({ result });
  } catch (err) {
    exitCode = 1;
    console.error('[example] failed:', err);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
    process.exit(exitCode);
  }
});
