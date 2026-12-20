import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSessionFromNativeSandbox,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { Sandbox } from '@vercel/sandbox';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await Sandbox.create({
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
  });
  const sandboxSession =
    createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);

  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
  });

  try {
    const session = await agent.createSession({ sandboxSession });
    const result = await agent.stream({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });

    await printFullStream({ result });

    console.log('finishReason:', await result.finishReason);
    console.log('usage:', await result.usage);
  } finally {
    await sandboxSession.destroy();
  }
});
