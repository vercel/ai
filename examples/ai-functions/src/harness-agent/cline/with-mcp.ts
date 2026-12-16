import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    harness: createCline({
      mcpServers: {
        context7: {
          type: 'streamableHttp',
          url: 'https://mcp.context7.com/mcp',
        },
      },
    }),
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
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt:
        'Use Context7 to find the current Next.js command for creating a new app. You must call a Context7 tool.',
    });
    await printFullStream({ result });
    const toolCalls = (await result.steps).flatMap(step => step.toolCalls);
    if (!toolCalls.some(toolCall => toolCall.dynamic)) {
      throw new Error('The harness did not call a Context7 tool.');
    }
    console.log('toolCalls:', JSON.stringify(toolCalls, null, 2));
    console.log('finishReason:', await result.finishReason);
    console.log('usage:', await result.usage);
  } catch (error) {
    process.exitCode = 1;
    throw error;
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
