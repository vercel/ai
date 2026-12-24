import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    getSandboxSession: sandbox.getSandboxSession,
    sandboxConfig: {
      workDir: 'repo',
      bootstrapHash: 'project-tools-v1',
      onBootstrap: async ({ session, workDir, abortSignal }) => {
        await session.writeTextFile({
          path: `${workDir}/TOOLS.md`,
          content: 'Project tools ready.\n',
          abortSignal,
        });
      },
    },
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
    const result = await agent.generate({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });
    console.log(result.text);
  } finally {
    await sandbox.destroy();
  }
});
