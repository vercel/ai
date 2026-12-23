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
  const diagnostics: string[] = [];
  const agent = new HarnessAgent({
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    auth: getHarnessAgentAuth(),
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
    debug: { enabled: true },
    onLog: event => {
      diagnostics.push(`${event.subsystem}:${event.message}`);
    },
  });

  const sandbox = await createVercelNetworkSandboxSession({
    template: await agent.getSandboxTemplate(),
  });
  try {
    const session = await agent.createSession({ sandboxSession: sandbox });
    const result = await agent.generate({
      session,
      prompt: 'Reply with the single word: ok',
    });

    console.log('Text:', result.text.trim());
    console.log('Diagnostics:', diagnostics);

    for (const expected of [
      'harness.drive:drive started',
      'harness.turn:turn started',
      'harness.step:step finished',
      'harness.turn:turn finished',
    ]) {
      if (!diagnostics.includes(expected)) {
        throw new Error(
          `Missing expected diagnostic '${expected}'. Observed: ${diagnostics.join(', ')}`,
        );
      }
    }
  } finally {
    await sandbox.stop();
  }
});
