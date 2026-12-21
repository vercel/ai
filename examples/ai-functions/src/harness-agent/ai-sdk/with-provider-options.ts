import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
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
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
  });

  const rejectingAgent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness,
    providerOptions: {
      gateway: {
        only: ['nonexistent-provider'],
      },
    },
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
  });

  const sandboxSession = await createVercelNetworkSandboxSession({
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
  });
  try {
    const session = await agent.createSession({ sandboxSession });
    const result = await agent.generate({
      session,
      prompt: 'Reply with a short greeting in one sentence.',
    });
    console.log('Valid providerOptions response:', result.text);

    const rejectingSession = await rejectingAgent.createSession({
      sandboxSession,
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
    await sandboxSession.destroy();
  }
});
