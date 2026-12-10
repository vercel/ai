import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createClaudeCode } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    harness: createClaudeCode({
      env: {
        AI_SDK_EXAMPLE_ENV: 'staging',
      },
    }),
    instructions:
      'Report environment values using the format `Environment: <value>`.',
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
    const result = await agent.generate({
      session,
      prompt:
        'Use Bash to read AI_SDK_EXAMPLE_ENV, then report its value as instructed.',
    });
    console.log('text:', result.text);
  } finally {
    await session?.destroy();
    await sandbox.delete();
  }
});
