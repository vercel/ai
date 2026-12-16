import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createGitHubCopilot } from './_create';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';

const githubCopilot = createGitHubCopilot();

run(async () => {
  const agent = new HarnessAgent({
    harness: githubCopilot,
  });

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
    console.log('--- turn 1: create ---');
    const first = await agent.stream({
      session,
      prompt: 'Create a file at `notes.md` containing the text "hello world".',
    });
    await printFullStream({ result: first });

    console.log('--- turn 2: edit ---');
    const second = await agent.stream({
      session,
      prompt: 'Edit `notes.md` to replace "hello" with "Hello" (capitalized).',
    });
    await printFullStream({ result: second });

    console.log('--- turn 3: read ---');
    const third = await agent.stream({
      session,
      prompt: 'Read `notes.md` and print its contents in your reply.',
    });
    await printFullStream({ result: third });
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
