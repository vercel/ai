/*
 * Verifies that access-token credentials configured on Vercel Sandbox survive
 * the HarnessAgent stop/resume lifecycle. No model turn is needed because the
 * credential lookup happens when the new agent instance resumes its sandbox.
 */
import {
  HarnessAgent,
  type HarnessAgentResumeSessionState,
} from '@ai-sdk/harness/agent';
import { createGitHubCopilot } from './_create';
import { createVercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox } from 'ai';
import { run } from '../../lib/run';

const githubCopilot = createGitHubCopilot();

run(async () => {
  process.exitCode = 1;

  const token = process.env.VERCEL_TOKEN;
  const teamId = process.env.VERCEL_TEAM_ID;
  const projectId = process.env.VERCEL_PROJECT_ID;
  if (token == null || teamId == null || projectId == null) {
    throw new Error(
      'VERCEL_TOKEN, VERCEL_TEAM_ID, and VERCEL_PROJECT_ID are required',
    );
  }

  const provider = createVercelSandbox({ token, teamId, projectId });
  const sandboxName = `harness-${crypto.randomUUID()}`;
  const sandbox = await experimental_createSandbox({
    provider: provider,
    ports: [4319],
    timeout: 10 * 60 * 1000,
    providerOptions: {
      vercel: {
        name: sandboxName,
        runtime: 'node24',
      },
    },
  });
  let activeSandbox = sandbox;
  try {
    let sessionId: string;
    let resumeState: HarnessAgentResumeSessionState;
    {
      const agent = new HarnessAgent({ harness: githubCopilot });
      const session = await agent.createSession({
        sandbox: activeSandbox,
      });
      sessionId = session.sessionId;
      resumeState = await session.stop();
    }

    {
      activeSandbox = await experimental_getSandbox({
        provider: provider,
        sandboxId: sandboxName,
      });
      await activeSandbox.resume();
      const agent = new HarnessAgent({ harness: githubCopilot });
      const session = await agent.createSession({
        sandbox: activeSandbox,
        sessionId,
        resumeFrom: resumeState,
      });
      if (!session.isResume) {
        throw new Error('expected resumed session');
      }
      await session.destroy();
    }

    console.log('Successfully resumed the named Vercel Sandbox session.');
    process.exitCode = 0;
  } finally {
    await activeSandbox.delete();
  }
});
