import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getHarnessAgentAuth } from '../_auth';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    mcpServers: {
      context7: {
        url: 'https://mcp.context7.com/mcp',
        deferLoading: true,
      },
    },
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
  });
  const sandboxSession = await createVercelNetworkSandboxSession({
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
  });
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
  try {
    session = await agent.createSession({ sandboxSession });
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
  } finally {
    if (
      session != null &&
      'destroy' in session &&
      typeof session.destroy === 'function'
    )
      await session.destroy();
    await sandboxSession.destroy();
  }
});
