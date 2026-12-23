import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createOpenCode(),
    model: 'anthropic/claude-haiku-4.5',
    getSandboxSession: sandbox.getSandboxSession,
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
    const result = await agent.generate({
      session,
      prompt:
        'What AI model are you running right now? Who is responding to me here?',
    });
    console.log(result.text);
  } finally {
    await sandbox.destroy();
  }
});
