import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { getHarnessAgentAuth } from '../_auth';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  type ToolApprovalRequestOutput,
} from 'ai';
import { createToolApprovalResponsesMessages } from '../../lib/harness-tool-approval';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({ tools: createAiSdkBuiltinTools() }),
    sandboxConfig: { workDir: '.' },
    builtinToolApprovalPolicy: {
      status: 'user-approval',
      overrides: {
        fileReads: {
          status: 'user-approval',
          rules: [
            { path: '$WORKDIR/**', status: 'approved' },
            { path: '/**/.env*', status: 'user-approval' },
          ],
        },
      },
    },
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
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
  try {
    await sandbox.workspace.writeFiles({
      files: [
        {
          path: 'readme.txt',
          content: 'Public project readme content.\n',
        },
      ],
    });
    await sandbox.workspace.writeFiles({
      files: [
        {
          path: '.env.local',
          content: 'SECRET_TOKEN=demo-env-value\n',
        },
      ],
    });

    session = await agent.createSession({ sandbox });
    const userApprovalRequests: ToolApprovalRequestOutput<any>[] = [];

    let streamResult = await agent.stream({
      session,
      prompt:
        'Use the file reading tool to read both `readme.txt` and `.env.local`, then report what each file contains in one sentence.',
    });

    while (true) {
      const pendingApprovals: ToolApprovalRequestOutput<any>[] = [];
      await printFullStream({
        result: streamResult,
        onToolApproval: toolApproval => {
          if (!toolApproval.isAutomatic) {
            pendingApprovals.push(toolApproval);
            userApprovalRequests.push(toolApproval);
          }
        },
      });

      if (pendingApprovals.length === 0) {
        break;
      }

      streamResult = await agent.stream({
        session,
        messages: createToolApprovalResponsesMessages({
          approvals: pendingApprovals,
          approved: true,
        }),
      });
    }

    if (userApprovalRequests.length !== 1) {
      throw new Error(
        `Expected exactly 1 user approval request (for .env.local), received ${userApprovalRequests.length}.`,
      );
    }

    const requestedInput = JSON.stringify(
      userApprovalRequests[0].toolCall.input,
    );
    if (!requestedInput.includes('.env.local')) {
      throw new Error(
        `Expected the user approval request to target .env.local, received ${requestedInput}.`,
      );
    }

    console.log('finishReason:', await streamResult.finishReason);
  } finally {
    if (
      session != null &&
      'destroy' in session &&
      typeof session.destroy === 'function'
    ) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
