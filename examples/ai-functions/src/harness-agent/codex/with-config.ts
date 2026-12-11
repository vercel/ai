import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { run } from '../../lib/run';
import { createCodex } from './_create';

const marker = 'CODEX_CONFIG_APPLIED';

run(async () => {
  const agent = new HarnessAgent({
    harness: createCodex({
      codexConfig: {
        instructions: `Include ${marker} in every response.`,
        model_verbosity: 'low',
      },
    }),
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
      prompt: 'In one sentence, what is the capital of France?',
    });
    console.log('text:', result.text);
    console.log('finishReason:', result.finishReason);
    console.log('usage:', result.usage);

    if (!result.text.includes(marker)) {
      throw new Error('Codex did not apply the native configuration.');
    }
  } finally {
    await session?.destroy();
    await sandbox.delete();
  }
});
