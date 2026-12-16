import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createOpenCode } from '@ai-sdk/harness-opencode';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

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

const cheaperModel = 'anthropic/claude-haiku-4.5';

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

run(async () => {
  const runtimeContext: { profile: Profile } = { profile: 'frontend' };
  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness: createOpenCode(),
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
      getPolicy: tool({
        description:
          'Return the validation code for the active project policy.',
        contextSchema: z.object({ policyCode: z.string() }),
        inputSchema: z.object({}),
        execute: async (_input, { context }) => ({ code: context.policyCode }),
      }),
    },
    toolsContext: {
      getPolicy: { policyCode: profiles.frontend.policyCode },
    },
    runtimeContext,
    callOptionsSchema: z.object({
      profile: z.enum(['frontend', 'backend']),
      useCheaperModel: z.boolean(),
    }),
    prepareCall: ({ options, ...call }) => {
      const profile = profiles[options.profile];
      return {
        ...call,
        model: options.useCheaperModel ? cheaperModel : undefined,
        instructions: `Include ${profile.instructionCode} in the answer.`,
        runtimeContext: { profile: options.profile },
        skills: [
          {
            name: `${options.profile}-workflow`,
            description: `Use for the current ${options.profile} validation request.`,
            content: `The active skill validation code is ${profile.skillCode}. Include it in the answer.`,
          },
        ],
        toolsContext: {
          getPolicy: { policyCode: profile.policyCode },
        },
      };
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
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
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
    if (
      session != null &&
      'destroy' in session &&
      typeof session.destroy === 'function'
    )
      await session.destroy();
    await sandbox.delete();
  }
});
