import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({ tools: createAiSdkBuiltinTools() }),
    getSandboxSession: async ({ sandboxId, abortSignal }) => {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId,
        abortSignal,
      });
      await sandbox.resume({ abortSignal });
      return sandbox;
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
    await sandbox.delete();
  }
});
