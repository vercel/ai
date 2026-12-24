import { HarnessAgent } from '@ai-sdk/harness/agent';
import { Output } from 'ai';
import { z } from 'zod';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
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
  const sandbox = createExampleSandbox();
  const harness = createAiSdk({
    tools: createAiSdkBuiltinTools({ toolSearch: true }),
  });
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
    getSandboxSession: sandbox.getSandboxSession,
  });
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
  try {
    session = await agent.createSession({ sandboxId: sandbox.sandboxId });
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
    await sandbox.destroy();
  }
});
