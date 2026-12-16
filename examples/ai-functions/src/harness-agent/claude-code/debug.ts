import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const diagnostics: string[] = [];
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
  });
  try {
    const agent = new HarnessAgent({
      harness: createClaudeCode(),
      auth: getHarnessAgentAuth(),
      getSandboxSession: async ({ sandboxId, abortSignal }) => {
        const sandbox = await experimental_getSandbox({
          provider: vercelSandbox,
          sandboxId,
          abortSignal,
        });
        await sandbox.resume({ abortSignal });
        return sandbox;
      },
      debug: { enabled: true },
      onLog: event => {
        diagnostics.push(`${event.subsystem}:${event.message}`);
      },
    });

    const session = await agent.createSession({ sandbox });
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
    await sandbox.delete();
  }
});
