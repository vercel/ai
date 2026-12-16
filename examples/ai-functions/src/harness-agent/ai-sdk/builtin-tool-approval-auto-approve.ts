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
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createAiSdk({ tools: createAiSdkBuiltinTools() }),
    sandboxConfig: { workDir: '.' },
    builtinToolApprovalPolicy: {
      status: 'approved',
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
          path: 'notes.txt',
          content: 'Auto-approved sandbox note.\n',
        },
      ],
    });

    session = await agent.createSession({ sandbox });
    const userApprovalRequests: ToolApprovalRequestOutput<any>[] = [];
    const seenCanonicalKinds = new Set<string>();

    const result = await agent.stream({
      session,
      prompt: [
        'Perform all three steps using your built-in tools:',
        '1. Read `notes.txt` using the file reading tool.',
        '2. Write `ok` to `summary.txt` using the file writing tool.',
        '3. Run `wc -c summary.txt` using the shell tool.',
        'Reply in one short sentence.',
      ].join('\n'),
    });
    await printFullStream({
      result,
      onToolCall: toolCall => {
        const canonicalKind = (
          toolCall.toolMetadata as
            | { canonicalTool?: { kind?: string } }
            | undefined
        )?.canonicalTool?.kind;
        if (canonicalKind != null) {
          seenCanonicalKinds.add(canonicalKind);
        }
      },
      onToolApproval: toolApproval => {
        if (!toolApproval.isAutomatic) {
          userApprovalRequests.push(toolApproval);
        }
      },
    });

    if (userApprovalRequests.length !== 0) {
      throw new Error(
        `Expected zero user approval requests, received ${userApprovalRequests.length}.`,
      );
    }

    for (const requiredKind of ['readFile', 'writeFile', 'shell']) {
      if (!seenCanonicalKinds.has(requiredKind)) {
        throw new Error(
          `Expected a '${requiredKind}' tool call to run, saw ${[...seenCanonicalKinds].join(', ')}.`,
        );
      }
    }

    const summary = await sandbox.workspace.readTextFile({
      path: 'summary.txt',
    });
    if (summary == null || !summary.includes('ok')) {
      throw new Error(
        `Expected summary.txt to contain "ok", received ${JSON.stringify(summary)}.`,
      );
    }

    console.log('finishReason:', await result.finishReason);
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
