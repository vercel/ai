import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { createGitHubCopilot } from './_create';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    harness: createGitHubCopilot(),
    sandboxConfig: {
      workDir: 'repo',
      bootstrapHash: 'project-tools-v1',
      onBootstrap: async ({ workspace, workDir, abortSignal }) => {
        await workspace.writeFiles({
          files: [
            {
              path: `${workDir}/TOOLS.md`,
              content: 'Project tools ready.\n',
            },
          ],
          abortSignal,
        });
      },
    },
  });
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    ports: [4319],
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
    const result = await agent.generate({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });
    console.log(result.text);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
