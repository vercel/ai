import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_getSandbox } from 'ai';
import { Sandbox } from '@vercel/sandbox';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { createDeepAgents } from './_create';

const deepAgents = createDeepAgents();

run(async () => {
  const nativeSandbox = await Sandbox.create({
    runtime: 'node24',
    ports: [4319],
    timeout: 10 * 60 * 1000,
  });
  const sandbox = await experimental_getSandbox({
    provider: vercelSandbox,
    sandboxId: nativeSandbox.name,
  });

  const agent = new HarnessAgent({
    harness: deepAgents,
  });

  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });

    await printFullStream({ result });

    console.log('finishReason:', await result.finishReason);
    console.log('usage:', await result.usage);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
