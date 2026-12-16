import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  tool,
  type ToolApprovalRequestOutput,
} from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { createToolApprovalResponseMessages } from '../../lib/harness-tool-approval';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({ tools: createAiSdkBuiltinTools() }),
    sandboxConfig: { workDir: '.' },
    builtinToolApprovalPolicy: {
      status: 'not-applicable',
      overrides: {
        bashCommands: { status: 'user-approval' },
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
    tools: {
      ping: tool({
        description: 'Return a simple test response from the host.',
        inputSchema: z.object({}),
        execute: async () => 'pong',
      }),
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
    const first = await agent.stream({
      session,
      prompt:
        'Run `ls` with the shell tool and call the `ping` host tool right away at the same time. Issue both tool calls in the same turn, in parallel, without waiting for either result. Then tell me the directory contents and the host tool response.',
    });
    let approval: ToolApprovalRequestOutput<any> | undefined;
    await printFullStream({
      result: first,
      onToolApproval: toolApproval => {
        if (!toolApproval.isAutomatic) {
          approval ??= toolApproval;
        }
      },
    });
    const canonicalKind = (
      approval?.toolCall.toolMetadata as
        | { canonicalTool?: { kind?: string } }
        | undefined
    )?.canonicalTool?.kind;
    if (canonicalKind !== 'shell') {
      throw new Error(
        `Expected a built-in shell tool approval request, received ${approval?.toolCall.toolName ?? 'none'}.`,
      );
    }

    const second = await agent.stream({
      session,
      messages: createToolApprovalResponseMessages({
        approval: approval!,
        approved: true,
      }),
    });
    await printFullStream({ result: second });
  } finally {
    await sandbox.delete();
  }
});
