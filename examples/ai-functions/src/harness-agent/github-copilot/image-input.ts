import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import fs from 'node:fs';
import { createGitHubCopilot } from './_create';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    harness: createGitHubCopilot(),
  });

  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    ports: [4319],
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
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
              data: fs.readFileSync('./data/comic-cat.png'),
            },
          ],
        },
      ],
    });
    console.log('text:', result.text);
    console.log('finishReason:', result.finishReason);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
