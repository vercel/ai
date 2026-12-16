import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { createCursorACP } from './_create';
import { run } from '../../lib/run';

const expectedCodename = 'ORCHID-NEBULA-47';

run(async () => {
  let assertNoWorkspaceSkillFiles: (() => Promise<void>) | undefined;
  const agent = new HarnessAgent({
    harness: createCursorACP(),
    sandboxConfig: {
      onSession: async ({ workspace, sessionWorkDir }) => {
        assertNoWorkspaceSkillFiles = async () => {
          const workspaceSkillFiles = await workspace.run({
            command: `find ${JSON.stringify(sessionWorkDir)} -type f -name SKILL.md -print`,
          });
          if (
            workspaceSkillFiles.exitCode !== 0 ||
            workspaceSkillFiles.stdout.trim() !== ''
          ) {
            throw new Error(
              `Harness skill files appeared in the project workspace: ${workspaceSkillFiles.stdout || workspaceSkillFiles.stderr}`,
            );
          }
        };
      },
    },
    skills: [
      {
        name: 'launch-codename',
        description:
          'Use when asked for the private launch codename. The answer is available only in the attached reference file.',
        content:
          'Read `references/codename.md`, then answer with only the codename from that file.',
        files: [
          {
            path: 'references/codename.md',
            content: `The private launch codename is ${expectedCodename}.`,
          },
        ],
      },
    ],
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
    const result = await agent.generate({
      session,
      prompt:
        'What is the private launch codename? Use the relevant available skill and reply with only the codename.',
    });
    console.log('text:', result.text);
    if (!result.text.includes(expectedCodename)) {
      throw new Error('Cursor ACP did not use the materialized skill.');
    }

    if (assertNoWorkspaceSkillFiles == null) {
      throw new Error('The sandbox session hook did not run.');
    }
    await assertNoWorkspaceSkillFiles();
    console.log('workspace skill files: none');
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
