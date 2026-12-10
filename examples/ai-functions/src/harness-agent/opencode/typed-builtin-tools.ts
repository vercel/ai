import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createOpenCode } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { tool, experimental_createSandbox } from 'ai';
import { z } from 'zod';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const openCode = createOpenCode();

/*
 * OpenCode twin of the typed-builtin-tools example. OpenCode's builtin tool
 * set includes file, shell, search, web fetch, and subagent tools; user tools
 * merge cleanly. TypeScript narrows `toolName` and `input` per tool across
 * both surfaces.
 */
run(async () => {
  const echo = tool({
    description: 'Return the given message back to the model.',
    inputSchema: z.object({ message: z.string() }),
    execute: async ({ message }: { message: string }) => ({ message }),
  });

  const agent = new HarnessAgent({
    harness: openCode,
    tools: { echo },
  });

  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    ports: [4319],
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
        'Call the `echo` tool with the message "hello", then run `uname -a` and tell me the kernel.',
    });

    await printFullStream({ result });
  } finally {
    await session?.destroy();
    await sandbox.delete();
  }
});
