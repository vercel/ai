import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createGitHubCopilot } from './_create';
import { run } from '../../lib/run';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';

const githubCopilot = createGitHubCopilot();

/*
 * ACP v1 has no portable manual compaction API. This example deliberately
 * allows the unsupported-capability error to propagate so the runtime's
 * behavior is visible to callers.
 */
run(async () => {
  const agent = new HarnessAgent({ harness: githubCopilot });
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
    await agent.generate({
      session,
      prompt: 'Reply with exactly ready.',
    });
    await session.compact();
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
