import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { tool, experimental_createSandbox } from 'ai';
import { z } from 'zod';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const cline = createCline();

run(async () => {
  const getUserName = tool({
    description: 'Ask the user to enter their name in the client.',
    inputSchema: z.object({}),
  });
  const agent = new HarnessAgent({
    harness: cline,
    tools: { getUserName },
  });

  let exitCode = 0;
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session = await agent.createSession({ sandbox });
  try {
    const first = await agent.stream({
      session,
      prompt:
        'Use the getUserName tool exactly once, then greet the user by name in one sentence.',
    });
    await printFullStream({ result: first });

    const toolCall = (await first.toolCalls).find(
      toolCall => toolCall.toolName === 'getUserName',
    );
    if (toolCall == null) {
      throw new Error('Expected a getUserName tool call.');
    }
    if (!session.hasUnfinishedTurn()) {
      throw new Error('Expected the turn to wait for a client tool result.');
    }

    const userName = 'Felix';

    const sessionId = session.sessionId;
    const continueFrom = await session.suspendTurn();
    if (
      !continueFrom.pendingToolResults?.some(
        pendingResult => pendingResult.toolCallId === toolCall.toolCallId,
      )
    ) {
      throw new Error('Expected serialized pending tool result state.');
    }

    session = await agent.createSession({
      sandbox,
      sessionId,
      continueFrom,
    });
    const continued = await agent.continueStream({
      session,
      toolResultContinuations: [
        {
          type: 'tool-result',
          toolCallId: toolCall.toolCallId,
          toolName: toolCall.toolName,
          output: { type: 'json', value: { name: userName } },
        },
      ],
    });
    await printFullStream({ result: continued });
    const continuedText = await continued.text;
    if (!continuedText.includes('Felix')) {
      throw new Error('Expected the agent response to include Felix.');
    }

    if (session.hasUnfinishedTurn()) {
      throw new Error('Expected the continued turn to finish.');
    }
  } catch (err) {
    exitCode = 1;
    console.error('[example] failed:', err);
  } finally {
    await session.destroy();
    await sandbox.delete();
    process.exit(exitCode);
  }
});
