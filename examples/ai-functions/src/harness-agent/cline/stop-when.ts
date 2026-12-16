import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { isStepCount, experimental_createSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const cline = createCline();

const prompt = `
Create a small TypeScript command-line program in this workspace.

Requirements:
- Write the program to src/index.ts.
- Have it print the first ten Fibonacci numbers.
- Run or inspect the program to verify it.
- Summarize the completed work.
`;

run(async () => {
  const agent = new HarnessAgent({
    harness: cline,
    stopWhen: isStepCount(1),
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
  let isFirstSlice = true;
  try {
    for (let slice = 1; ; slice += 1) {
      console.log(`--- slice ${slice} ---`);
      const result = isFirstSlice
        ? await agent.stream({ session, prompt })
        : await agent.continueStream({ session });
      isFirstSlice = false;

      await printFullStream({ result });
      console.log('steps:', (await result.steps).length);

      if (!session.hasUnfinishedTurn()) {
        console.log('finishReason:', await result.finishReason);
        console.log('usage:', await result.usage);
        break;
      }

      const sessionId = session.sessionId;
      const continueFrom = await session.suspendTurn();
      session = await agent.createSession({
        sandbox,
        sessionId,
        continueFrom,
      });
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
