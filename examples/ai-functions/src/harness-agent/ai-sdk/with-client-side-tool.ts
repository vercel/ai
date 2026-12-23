import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const getUserName = tool({
    description: 'Ask the user to enter their name in the client.',
    inputSchema: z.object({}),
  });

  const agent = new HarnessAgent({
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    auth: getHarnessAgentAuth(),
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
    tools: { getUserName },
  });

  const sandbox = await createVercelNetworkSandboxSession({
    template: await agent.getSandboxTemplate(),
  });
  try {
    const session = await agent.createSession({ sandboxSession: sandbox });
    const first = await agent.generate({
      session,
      prompt:
        'Use the getUserName tool exactly once, then greet the user by name in one sentence.',
    });

    console.log(
      `First response: finishReason=${first.finishReason}, stoppedBy=${first.stoppedBy}`,
    );
    if (first.stoppedBy !== 'tool-without-execute') {
      throw new Error(
        `Expected stoppedBy='tool-without-execute', got ${first.stoppedBy}`,
      );
    }

    const toolCall = first.toolCalls.find(
      call => call.toolName === 'getUserName',
    );
    if (toolCall == null) {
      throw new Error('Expected a getUserName tool call.');
    }

    const resumed = await agent.generate({
      session,
      messages: [
        {
          role: 'user',
          content:
            'Use the getUserName tool exactly once, then greet the user by name in one sentence.',
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: toolCall.toolCallId,
              toolName: toolCall.toolName,
              input: toolCall.input,
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: toolCall.toolCallId,
              toolName: toolCall.toolName,
              output: { type: 'json', value: { name: 'Felix' } },
            },
          ],
        },
      ],
    });

    console.log('Final text:', resumed.text);
    if (resumed.stoppedBy !== 'model') {
      throw new Error(`Expected stoppedBy='model', got ${resumed.stoppedBy}`);
    }
    if (!resumed.text.includes('Felix')) {
      throw new Error(`Expected greeting to include Felix: ${resumed.text}`);
    }
  } finally {
    await sandbox.stop();
  }
});
