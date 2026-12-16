import {
  HarnessAgent,
  createHarnessSandboxTemplate,
  type HarnessAgentAdapter,
  type HarnessAgentSandboxConfig,
} from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { createCodex } from '@ai-sdk/harness-codex';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { createPi } from '@ai-sdk/harness-pi';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { createCline } from './cline/_create';
import { createDeepAgents } from './deepagents/_create';
import { run } from '../lib/run';

const harnesses = [
  { name: 'claude-code', harness: createClaudeCode() },
  { name: 'cline', harness: createCline() },
  { name: 'codex', harness: createCodex() },
  { name: 'deepagents', harness: createDeepAgents() },
  { name: 'opencode', harness: createOpenCode() },
  { name: 'pi', harness: createPi() },
] satisfies ReadonlyArray<{ name: string; harness: HarnessAgentAdapter }>;

const sandboxConfig = {
  workDir: '.',
  bootstrapHash: 'shared-harness-tools-v1',
  onBootstrap: async ({ workspace, workDir, abortSignal }) => {
    await workspace.writeFiles({
      files: [
        {
          path: `${workDir}/PREPARED.md`,
          content:
            'This file was written before the shared sandbox snapshot.\n',
        },
      ],
      abortSignal,
    });
  },
  onSession: async ({ workspace, sessionWorkDir, abortSignal }) => {
    await workspace.writeFiles({
      files: [
        {
          path: `${sessionWorkDir}/SESSION.md`,
          content: 'This file was written for the current harness session.\n',
        },
      ],
      abortSignal,
    });
  },
} satisfies HarnessAgentSandboxConfig;

run(async () => {
  const template = await createHarnessSandboxTemplate({
    harnesses: harnesses.map(({ harness }) => harness),
    sandboxConfig,
  });
  console.log('shared template identity:', template?.identity);

  for (const { name, harness } of harnesses) {
    const sandbox = await experimental_createSandbox({
      provider: vercelSandbox,
      ports: [4319],
      template,
      providerOptions: {
        vercel: {
          runtime: 'node24',
        },
      },
    });
    const agent = new HarnessAgent({ harness, sandboxConfig });
    try {
      const session = await agent.createSession({ sandbox });
      try {
        const result = await agent.generate({
          session,
          prompt: `Use your sandbox's bash tool, not inference. Read and report the exact contents of PREPARED.md. If VISITS.txt already exists, report failure and stop. Write exactly "${name}" plus a newline to VISITS.txt, then read and report its exact contents.`,
        });
        console.log(`[${name}]`, result.text);
      } finally {
        if ('destroy' in session) {
          await session.destroy();
        }
      }
    } finally {
      await sandbox.delete();
    }
  }
});
