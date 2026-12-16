import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createClaudeCode(),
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
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  try {
    const session = await agent.createSession({ sandbox });
    const result = await agent.generate({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });
    console.log('text:', result.text);
    console.log('finishReason:', result.finishReason);
    console.log('usage:', result.usage);
  } finally {
    await sandbox.delete();
  }
});
