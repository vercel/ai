import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createDeepAgents } from './_create';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { createToolApprovalResponseMessages } from '../../lib/harness-tool-approval';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, type ToolApprovalRequestOutput } from 'ai';

const deepAgents = createDeepAgents();

run(async () => {
  const agent = new HarnessAgent({
    harness: deepAgents,
    permissionMode: 'allow-edits',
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
    const first = await agent.stream({
      session,
      prompt: 'Run `pwd` with the bash tool and tell me the working directory.',
    });
    let approval: ToolApprovalRequestOutput<any> | undefined;
    await printFullStream({
      result: first,
      onToolApproval: toolApproval => {
        approval ??= toolApproval;
      },
    });
    if (approval?.toolCall.toolName !== 'bash') {
      throw new Error('Expected a built-in bash tool approval request.');
    }

    const second = await agent.stream({
      session,
      messages: createToolApprovalResponseMessages({
        approval,
        approved: true,
      }),
    });
    await printFullStream({ result: second });
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
