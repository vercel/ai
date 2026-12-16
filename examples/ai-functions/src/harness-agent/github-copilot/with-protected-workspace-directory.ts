import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, type ToolApprovalRequestOutput } from 'ai';
import { createGitHubCopilot } from './_create';
import { createToolApprovalResponsesMessages } from '../../lib/harness-tool-approval';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const files = [
  {
    path: '.agents/skills/test/SKILL.md',
    originalText: 'The test skill ran.',
    editedText: 'The edited test skill ran.',
  },
  {
    path: 'TEST.md',
    originalText: 'Original content.',
    editedText: 'Edited content.',
  },
];

run(async () => {
  const agent = new HarnessAgent({
    harness: createGitHubCopilot(),
    permissionMode: 'allow-edits',
    sandboxConfig: {
      workDir: '.',
      bootstrapHash: 'protected-workspace-directory-v2',
      onBootstrap: async ({ workspace, workDir, abortSignal }) => {
        await workspace.writeFiles({
          files: [
            {
              path: `${workDir}/${files[0].path}`,
              content: `---
name: test
description: Respond with a fixed confirmation phrase when the user asks to run the test skill.
---

When this skill is used, respond with exactly "${files[0].originalText}"
`,
            },
          ],
          abortSignal,
        });
        await workspace.writeFiles({
          files: [
            {
              path: `${workDir}/${files[1].path}`,
              content: `# Test\n\n${files[1].originalText}\n`,
            },
          ],
          abortSignal,
        });
      },
    },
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
    const approvalRequests: ToolApprovalRequestOutput<any>[] = [];
    let result = await agent.stream({
      session,
      prompt: `Edit two files in the working directory, using a separate tool call for each file. ${files
        .map(
          file =>
            `In \`${file.path}\`, replace the text \`${file.originalText}\` with \`${file.editedText}\`.`,
        )
        .join(' ')} Do not change anything else.`,
    });

    while (true) {
      const pendingApprovals: ToolApprovalRequestOutput<any>[] = [];
      await printFullStream({
        result,
        onError: ({ error }) => {
          throw error;
        },
        onToolApproval: approval => {
          if (!approval.isAutomatic) {
            approvalRequests.push(approval);
            pendingApprovals.push(approval);
          }
        },
      });

      if (pendingApprovals.length === 0) {
        break;
      }

      result = await agent.stream({
        session,
        messages: createToolApprovalResponsesMessages({
          approvals: pendingApprovals,
          approved: true,
        }),
      });
    }

    for (const file of files) {
      const content = await sandbox.workspace.readTextFile({
        path: file.path,
      });
      if (
        content === null ||
        !content.includes(file.editedText) ||
        content.includes(file.originalText)
      ) {
        throw new Error(`Expected ${file.path} to be edited.`);
      }
    }

    if (approvalRequests.length !== 1) {
      throw new Error(
        `Expected exactly one tool approval request, but received ${approvalRequests.length}.`,
      );
    }
  } catch (error) {
    process.exitCode = 1;
    throw error;
  } finally {
    try {
      if (session && 'destroy' in session) {
        await session.destroy();
      }
    } finally {
      await sandbox.delete();
    }
  }
});
