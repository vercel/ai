import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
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
    const result = await agent.generate({
      session,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'In one sentence, what animal is in this image?',
            },
            {
              type: 'file',
              mediaType: 'image/png',
              data: new URL(
                'https://github.com/vercel/ai/blob/main/examples/ai-functions/data/comic-cat.png?raw=true',
              ),
            },
          ],
        },
      ],
    });
    console.log('text:', result.text);
    console.log('finishReason:', result.finishReason);
  } finally {
    await sandbox.destroy();
  }
});
