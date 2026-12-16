import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createGitHubCopilot } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { tool, experimental_createSandbox } from 'ai';
import { z } from 'zod';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const githubCopilot = createGitHubCopilot();

/*
 * Demonstrates that a HarnessAgent's `fullStream` exposes both the harness's
 * built-in tool calls (`create`/`edit`/…) and user-defined tool
 * calls under a single, fully-typed union. The `toolName` field narrows to
 * the known names; the `input` field narrows per tool to the declared
 * schema. No casts.
 */
run(async () => {
  const today = tool({
    description: 'Return the current date in ISO format.',
    inputSchema: z.object({}),
    execute: async () => ({ iso: new Date().toISOString().slice(0, 10) }),
  });

  const agent = new HarnessAgent({
    harness: githubCopilot,
    tools: { today },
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
        'Use the `today` tool, then create a file `notes.md` containing the date you got back.',
    });

    await printFullStream({ result });
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
