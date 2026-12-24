import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
  const harness = createAiSdk({
    tools: createAiSdkBuiltinTools({ toolSearch: true }),
  });

  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness,
    providerOptions: {
      gateway: {
        order: ['anthropic', 'bedrock'],
      },
    },
    getSandboxSession: sandbox.getSandboxSession,
  });

  const rejectingAgent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness,
    providerOptions: {
      gateway: {
        only: ['nonexistent-provider'],
      },
    },
    getSandboxSession: sandbox.getSandboxSession,
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
    const result = await agent.generate({
      session,
      prompt: 'Reply with a short greeting in one sentence.',
    });
    console.log('Valid providerOptions response:', result.text);

    const rejectingSession = await rejectingAgent.createSession({
      sandboxId: sandbox.sandboxId,
    });
    let rejected = false;
    try {
      await rejectingAgent.generate({
        session: rejectingSession,
        prompt: 'Reply with a short greeting in one sentence.',
      });
    } catch (error) {
      rejected = true;
      console.log(
        'Invalid gateway.only providerOptions rejected as expected:',
        error instanceof Error ? error.message : String(error),
      );
    }

    if (!rejected) {
      throw new Error(
        'Expected AI Gateway to reject providerOptions.gateway.only = ["nonexistent-provider"].',
      );
    }
  } finally {
    await sandbox.destroy();
  }
});
