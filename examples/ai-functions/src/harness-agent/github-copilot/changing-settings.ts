import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { tool, experimental_createSandbox } from 'ai';
import { z } from 'zod/v4';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { createGitHubCopilot, getGitHubCopilotExampleModel } from './_create';

const profiles = {
  frontend: {
    instructionCode: 'FRONTEND_INSTRUCTION_17',
    policyCode: 'FRONTEND_POLICY_29',
    skillCode: 'FRONTEND_SKILL_41',
  },
  backend: {
    instructionCode: 'BACKEND_INSTRUCTION_53',
    policyCode: 'BACKEND_POLICY_67',
    skillCode: 'BACKEND_SKILL_83',
  },
} as const;

type Profile = keyof typeof profiles;

const changedModel = getGitHubCopilotExampleModel();

const turns = [
  {
    label: 'default model',
    profile: 'frontend',
    useCheaperModel: false,
    prompt:
      'My name is Felix, by the way. Read the active workflow skill, call getPolicy, and include every validation code in your answer.',
  },
  {
    label: 'changed model',
    profile: 'frontend',
    useCheaperModel: true,
    prompt:
      'Remember my name? Include it in your answer. Read the active workflow skill, call getPolicy, and include every validation code in your answer.',
    remembersName: true,
  },
  {
    label: 'changed profile',
    profile: 'backend',
    useCheaperModel: true,
    prompt:
      'Read the active workflow skill, call getPolicy, and include every validation code in your answer.',
  },
] as const;

function createPolicyTool(profile: Profile) {
  return tool({
    description: 'Return the validation code for the active project policy.',
    inputSchema: z.object({}),
    execute: async () => ({ code: profiles[profile].policyCode }),
  });
}

run(async () => {
  const agent = new HarnessAgent({
    harness: createGitHubCopilot(),
    tools: { getPolicy: createPolicyTool('frontend') },
    callOptionsSchema: z.object({
      profile: z.enum(['frontend', 'backend']),
      useCheaperModel: z.boolean(),
    }),
    prepareCall: ({ options, ...call }) => {
      const profile = profiles[options.profile];
      return {
        ...call,
        model: options.useCheaperModel ? changedModel : undefined,
        instructions: `Include ${profile.instructionCode} in the answer.`,
        runtimeContext: { profile: options.profile },
        skills: [
          {
            name: `${options.profile}-workflow`,
            description: `Use for the current ${options.profile} validation request.`,
            content: `The active skill validation code is ${profile.skillCode}. Include it in the answer.`,
          },
        ],
        tools: { getPolicy: createPolicyTool(options.profile) },
      };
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
    for (const turn of turns) {
      console.log(`--- ${turn.label} turn ---`);
      const result = await agent.stream({
        session,
        prompt: turn.prompt,
        options: {
          profile: turn.profile,
          useCheaperModel: turn.useCheaperModel,
        },
      });
      let text = '';
      await printFullStream({
        result,
        onText: part => {
          text += part.text;
        },
      });

      if ((await result.finalStep).runtimeContext.profile !== turn.profile) {
        throw new Error(`${turn.label} turn did not use its prepared context.`);
      }

      for (const code of Object.values(profiles[turn.profile])) {
        if (!text.includes(code)) {
          throw new Error(
            `${turn.label} turn did not use its prepared settings: missing ${code}`,
          );
        }
      }
      if ('remembersName' in turn && !text.includes('Felix')) {
        throw new Error(
          'The second turn did not retain the name from the first turn.',
        );
      }
    }
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
