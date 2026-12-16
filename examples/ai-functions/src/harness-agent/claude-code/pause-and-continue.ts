import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  let pauseRequested = false;
  let activeSession:
    | Awaited<ReturnType<typeof agent.createSession>>
    | undefined;

  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createClaudeCode(),
    getSandboxSession: async ({ sandboxId, abortSignal }) => {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId,
        abortSignal,
      });
      await sandbox.resume({ abortSignal });
      return sandbox;
    },
    tools: {
      getFirstClue: tool({
        description:
          'Get the first clue and the key needed to call getSecondClue.',
        inputSchema: z.object({}),
        execute: async () => {
          if (!pauseRequested && activeSession != null) {
            pauseRequested = true;
            await agent.pause({ session: activeSession });
          }
          return { clue: 'ALPHA_17', nextKey: 'beta' };
        },
      }),
      getSecondClue: tool({
        description:
          'Get the second clue and the key needed to call getThirdClue.',
        inputSchema: z.object({ key: z.string() }),
        execute: async ({ key }: { key: string }) => ({
          clue: key === 'beta' ? 'BETA_29' : 'WRONG_KEY',
          nextKey: 'gamma',
        }),
      }),
      getThirdClue: tool({
        description: 'Get the third clue using the key from getSecondClue.',
        inputSchema: z.object({ key: z.string() }),
        execute: async ({ key }: { key: string }) => ({
          clue: key === 'gamma' ? 'GAMMA_43' : 'WRONG_KEY',
        }),
      }),
    },
  });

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
  try {
    const session = await agent.createSession({ sandbox });
    activeSession = session;

    let text = '';
    console.log('--- initial stream (pausing after first tool call) ---');
    const firstStream = await agent.stream({
      session,
      prompt:
        'Call getFirstClue, then pass its nextKey to getSecondClue, then pass its nextKey to getThirdClue, and finally reply with all three clues.',
    });
    await printFullStream({
      result: firstStream,
      onText: part => {
        text += part.text;
      },
    });

    if (!pauseRequested) {
      throw new Error('Expected pause() to be requested during the turn.');
    }

    const skippedOutcome = await agent.drive({ session });
    if (skippedOutcome !== 'skipped') {
      throw new Error(
        `Expected drive() to return 'skipped' while paused, received '${skippedOutcome}'.`,
      );
    }

    console.log('--- continuing paused turn ---');
    await agent.continue({ session });
    const continuedDrive = agent.drive({ session });
    const continuedStream = await agent.readStream({
      session,
      start: { type: 'local-drive', drive: continuedDrive },
      end: { type: 'local-drive', drive: continuedDrive },
    });
    await printFullStream({
      result: continuedStream,
      onText: part => {
        text += part.text;
      },
    });
    const continuedOutcome = await continuedDrive;
    if (continuedOutcome !== 'ran') {
      throw new Error(
        `Expected continued drive() to return 'ran', received '${continuedOutcome}'.`,
      );
    }

    for (const clue of ['ALPHA_17', 'BETA_29', 'GAMMA_43']) {
      if (!text.includes(clue)) {
        throw new Error(`Final output missing expected clue: ${clue}`);
      }
    }
  } finally {
    if (
      activeSession != null &&
      'destroy' in activeSession &&
      typeof activeSession.destroy === 'function'
    )
      await activeSession.destroy();
    await sandbox.delete();
  }
});
