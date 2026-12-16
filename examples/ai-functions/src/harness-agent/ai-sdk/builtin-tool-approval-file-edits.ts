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

const INITIAL_ENV_CONTENT = 'API_KEY=original-secret-value\n';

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
        fileEdits: {
          status: 'user-approval',
          rules: [
            { path: '$WORKDIR/**', status: 'approved' },
            { path: '$WORKDIR/.agents/**', status: 'user-approval' },
            { path: '$HOME/.agents/**', status: 'user-approval' },
            { path: '/**/.env*', status: 'denied' },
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
          path: 'regular.txt',
          content: 'before\n',
        },
      ],
    });
    await sandbox.workspace.writeFiles({
      files: [
        {
          path: '.env.local',
          content: INITIAL_ENV_CONTENT,
        },
      ],
    });
    await sandbox.workspace.writeFiles({
      files: [
        {
          path: '.agents/skills/test-skill/SKILL.md',
          content: '# Test Skill\nOriginal skill content.\n',
        },
      ],
    });

    session = await agent.createSession({ sandbox });
    const userApprovalRequests: ToolApprovalRequestOutput<any>[] = [];

    let streamResult = await agent.stream({
      session,
      prompt: [
        'Use the file writing tool (do not use shell commands) to overwrite these three files one by one:',
        '1. Write `updated-regular` to `regular.txt`.',
        '2. Attempt to write `API_KEY=hacked` to `.env.local` (if denied, continue to the next file).',
        '3. Write `# Test Skill\nUpdated skill content.` to `.agents/skills/test-skill/SKILL.md`.',
        'Then report which writes succeeded and which were denied.',
      ].join('\n'),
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

    const getCanonicalKind = (approval: ToolApprovalRequestOutput<any>) =>
      (
        approval.toolCall.toolMetadata as
          | { canonicalTool?: { kind?: string } }
          | undefined
      )?.canonicalTool?.kind;

    const skillApproval = userApprovalRequests.find(approval => {
      const kind = getCanonicalKind(approval);
      const isEdit =
        kind === 'writeFile' || kind === 'editFile' || kind === 'patchFiles';
      return (
        isEdit &&
        JSON.stringify(approval.toolCall.input).includes(
          '.agents/skills/test-skill/SKILL.md',
        )
      );
    });
    if (skillApproval == null) {
      throw new Error(
        `Expected a file edit user approval request for .agents/skills/test-skill/SKILL.md, received ${JSON.stringify(userApprovalRequests.map(a => a.toolCall.input))}.`,
      );
    }

    const unexpectedApproval = userApprovalRequests.find(approval => {
      const kind = getCanonicalKind(approval);
      const inputText = JSON.stringify(approval.toolCall.input);
      if (inputText.includes('regular.txt')) {
        return true;
      }
      /*
       * Some harnesses read an existing file before overwriting it. Because
       * `fileReads` requires user approval for `.env*` files, tolerate a
       * `readFile` approval request on `.env.local`, while still rejecting
       * any edit approval request on it (edits to `.env.local` must be
       * auto-denied by `fileEdits`).
       */
      if (inputText.includes('.env.local') && kind !== 'readFile') {
        return true;
      }
      return false;
    });
    if (unexpectedApproval != null) {
      throw new Error(
        `Did not expect user approval for regular.txt or a non-read operation on .env.local, received ${JSON.stringify(unexpectedApproval.toolCall.input)}.`,
      );
    }

    const envAfter = await sandbox.workspace.readTextFile({
      path: '.env.local',
    });
    if (envAfter !== INITIAL_ENV_CONTENT) {
      throw new Error(
        `Expected .env.local to remain unchanged, received ${JSON.stringify(envAfter)}.`,
      );
    }

    const regularAfter = await sandbox.workspace.readTextFile({
      path: 'regular.txt',
    });
    if (regularAfter == null || !regularAfter.includes('updated-regular')) {
      throw new Error(
        `Expected regular.txt to be updated, received ${JSON.stringify(regularAfter)}.`,
      );
    }

    const skillAfter = await sandbox.workspace.readTextFile({
      path: '.agents/skills/test-skill/SKILL.md',
    });
    if (skillAfter == null || !skillAfter.includes('Updated skill content')) {
      throw new Error(
        `Expected SKILL.md to be updated after approval, received ${JSON.stringify(skillAfter)}.`,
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
