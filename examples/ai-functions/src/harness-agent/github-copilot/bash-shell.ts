import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { createGitHubCopilot } from './_create';

run(async () => {
  const agent = new HarnessAgent({
    harness: createGitHubCopilot(),
    permissionMode: 'allow-all',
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
    const result = await agent.stream({
      session,
      prompt:
        'Start an asynchronous Bash command that prints READY after two seconds. Use read_bash until you see READY, then stop it if it is still running.',
    });
    await printFullStream({ result });
    const toolNames = new Set(
      (await result.toolCalls).map(toolCall => toolCall.toolName),
    );
    if (!toolNames.has('bash') || !toolNames.has('read_bash')) {
      throw new Error('Expected asynchronous bash and read_bash calls.');
    }
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
