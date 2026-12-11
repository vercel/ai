import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createOpenCode } from './_create';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';

const openCode = createOpenCode();

/*
 * Context compaction (OpenCode).
 *
 * OpenCode performs context compaction natively. The harness observes it
 * and surfaces a single `compaction` event, which `streamText`-style consumers
 * see as a synthetic `compaction` tool-call / tool-result pair (printed below
 * under "TOOL CALL" / "TOOL RESULT"): the result carries
 * `{ trigger, summary, tokensBefore?, tokensAfter? }`.
 *
 * Triggering: `session.compact()` calls OpenCode's native compaction API.
 * OpenCode compaction is session-scoped, so this example compacts between
 * turns and observes the buffered compaction event on the next stream.
 */
run(async () => {
  const agent = new HarnessAgent({ harness: openCode });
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
    console.log('--- turn 1: build up some context ---');
    const first = await agent.stream({
      session,
      prompt:
        'In about 8 sentences, explain how a modern CPU pipeline executes an instruction.',
    });
    await printFullStream({ result: first });

    console.log('\n--- compacting between turns ---');
    await session.compact();

    console.log(
      '\n--- turn 2: the buffered compaction is observed on this stream ---',
    );
    const second = await agent.stream({
      session,
      prompt: 'Now write a short haiku about that explanation.',
    });
    await printFullStream({ result: second });
  } finally {
    await session?.destroy();
    await sandbox.delete();
  }
});
