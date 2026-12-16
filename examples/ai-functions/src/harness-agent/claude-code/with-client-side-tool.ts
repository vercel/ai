import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
  });
  try {
    const getUserName = tool({
      description: 'Ask the user to enter their name in the client.',
      inputSchema: z.object({}),
    });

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
      tools: { getUserName },
    });

    const session = await agent.createSession({ sandbox });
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
    await sandbox.delete();
  }
});
