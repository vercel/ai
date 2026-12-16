import { HarnessAgent } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  Output,
} from 'ai';
import { z } from 'zod';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

const output = Output.object({
  schema: z.object({
    recipe: z.object({
      name: z.string(),
      ingredients: z.array(
        z.object({
          name: z.string(),
          amount: z.number(),
          unit: z.enum(['oz', 'fl oz', 'cup', 'gallon']),
        }),
      ),
      steps: z.array(z.string()),
    }),
  }),
});

run(async () => {
  const harness = createClaudeCode();
  if (!harness.capabilities.structuredOutput) {
    console.log(
      `Harness '${harness.harnessId}' does not advertise structured output support; skipping.`,
    );
    return;
  }

  const agent = new HarnessAgent({
    auth: getHarnessAgentAuth(),
    harness,
    output,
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
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt: 'Generate a lasagna recipe.',
    });

    for await (const partialObject of result.partialOutputStream) {
      console.clear();
      console.dir(partialObject, { depth: Infinity });
    }

    const structured = await result.output;
    console.log('output:', JSON.stringify(structured, null, 2));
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
