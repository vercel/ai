import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import fs from 'node:fs';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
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
    await sandboxSession.destroy();
  }
});
