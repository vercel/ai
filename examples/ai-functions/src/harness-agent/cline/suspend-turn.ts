import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const cline = createCline();

const prompt = `
Create a complete retro Snake game in this workspace.

Requirements:
- Write a single playable HTML file named snake.html.
- Include keyboard controls, score, game-over and restart behavior.
- Use a pixel-art visual style with no external assets.
- After writing the file, inspect it and make one improvement pass.
`;

const suspendAfterMs = 10000;

function wait({ ms }: { ms: number }) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

run(async () => {
  const agent = new HarnessAgent({
    harness: cline,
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
    console.log('--- turn 1: stream ---');
    const result = await agent.stream({ session, prompt });
    const stream = printFullStream({ result });

    await wait({ ms: suspendAfterMs });

    console.log('\n--- suspend turn ---');
    const continueFrom = await session.suspendTurn();
    await stream;
    console.log('continueFrom:');

    console.log('--- continue turn ---');
    session = await agent.createSession({
      sandbox,
      sessionId: session.sessionId,
      continueFrom,
    });
    const continued = await agent.continueStream({ session });
    await printFullStream({ result: continued });

    console.log('finishReason:', await continued.finishReason);
    console.log('usage:', await continued.usage);
  } catch (err) {
    exitCode = 1;
    console.error('[example] failed:', err);
  } finally {
    await session.destroy();
    await sandbox.delete();
    process.exit(exitCode);
  }
});
