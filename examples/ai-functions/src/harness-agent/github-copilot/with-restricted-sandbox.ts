import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createGitHubCopilot } from './_create';
import {
  createVercelNetworkSandboxSessionFromNativeSandbox,
  createVercelSandboxSessionFromNativeSandbox,
} from '@ai-sdk/sandbox-vercel';
import { Sandbox } from '@vercel/sandbox';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await Sandbox.create({
    runtime: 'node24',
    ports: [4000],
    timeout: 10 * 60 * 1000,
  });

  const sandboxSession =
    createVercelNetworkSandboxSessionFromNativeSandbox(sandbox);
  const portEndpoint = await sandboxSession.getPortEndpoint({
    port: 4000,
    protocol: 'ws',
  });
  const githubCopilot = createGitHubCopilot({ port: 4000, portEndpoint });
  const agent = new HarnessAgent({
    harness: githubCopilot,
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({
      sandboxSession: createVercelSandboxSessionFromNativeSandbox(sandbox),
    });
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
    await sandboxSession.destroy();
  }
});
