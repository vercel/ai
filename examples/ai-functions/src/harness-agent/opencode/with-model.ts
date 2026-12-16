import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createOpenCode(),
    model: 'anthropic/claude-haiku-4.5',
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
      prompt:
        'What AI model are you running right now? Who is responding to me here?',
    });
    console.log(result.text);
  } finally {
    await sandbox.delete();
  }
});
