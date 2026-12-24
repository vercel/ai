import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
  const diagnostics: string[] = [];
  const agent = new HarnessAgent({
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    auth: getHarnessAgentAuth(),
    getSandboxSession: sandbox.getSandboxSession,
    debug: { enabled: true },
    onLog: event => {
      diagnostics.push(`${event.subsystem}:${event.message}`);
    },
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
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
    await sandbox.destroy();
  }
});
