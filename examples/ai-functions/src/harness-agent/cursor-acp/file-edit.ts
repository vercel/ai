import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createVercelNetworkSandboxSession } from '@ai-sdk/sandbox-vercel';
import { createCursorACP } from './_create';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    harness: createCursorACP(),
  });
  const sandboxSession = await createVercelNetworkSandboxSession({
    runtime: 'node24',
    ports: [4000],
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandboxSession });
    const createResult = await agent.stream({
      session,
      prompt:
        'Create `notes.md` containing exactly "hello world", then report what you changed.',
    });
    await printFullStream({ result: createResult });

    const editResult = await agent.stream({
      session,
      prompt:
        'Edit `notes.md` to capitalize "Hello", then report what you changed.',
    });
    await printFullStream({ result: editResult });
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandboxSession.destroy();
  }
});
