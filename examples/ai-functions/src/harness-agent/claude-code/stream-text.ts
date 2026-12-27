import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createClaudeCode(),
    getSandboxSession: sandbox.getSandboxSession,
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
    const result = await agent.stream({
      session,
      prompt: 'Recite the first sentence of "A Tale of Two Cities".',
    });

    await printFullStream({ result });

    console.log('finishReason:', await result.finishReason);
    console.log('usage:', await result.usage);
  } finally {
    await sandbox.destroy();
  }
});
