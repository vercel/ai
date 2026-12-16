import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { createCline } from './_create';
import { captureHarnessStreamStarts } from '../../lib/capture-harness-stream-starts';
import { run } from '../../lib/run';

run(async () => {
  const { harness, streamStarts } = captureHarnessStreamStarts({
    harness: createCline(),
  });
  const agent = new HarnessAgent({ harness });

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
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.generate({
      session,
      prompt: 'Reply with exactly one word: OK.',
    });
    console.log('text:', result.text);

    const streamStart = streamStarts[0];
    console.log('stream-start:', streamStart);
    if (streamStart?.modelId == null || streamStart.modelId === '') {
      throw new Error('The stream-start part did not include a modelId.');
    }
    console.log('modelId:', streamStart.modelId);
  } catch (err) {
    exitCode = 1;
    console.error('[example] failed:', err);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
    process.exit(exitCode);
  }
});
