import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_getSandbox } from 'ai';
import { Sandbox } from '@vercel/sandbox';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const nativeSandbox = await Sandbox.create({
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
  });
  const sandbox = await experimental_getSandbox({
    provider: vercelSandbox,
    sandboxId: nativeSandbox.name,
  });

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
  });

  try {
    const session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });

    await printFullStream({ result });

    console.log('finishReason:', await result.finishReason);
    console.log('usage:', await result.usage);
  } finally {
    await sandbox.delete();
  }
});
