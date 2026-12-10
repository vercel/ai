import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createFx } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  UnsupportedFunctionalityError,
  type Experimental_Sandbox as Sandbox,
} from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  const fx = createFx();
  const agent = new HarnessAgent({
    harness: fx,
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({
      sandbox: {
        ...sandbox,
        async getPortEndpoint() {
          throw new UnsupportedFunctionalityError({
            functionality: 'sandbox port endpoints',
          });
        },
        async setNetworkPolicy() {
          throw new UnsupportedFunctionalityError({
            functionality: 'sandbox network policy',
          });
        },
        async addRequestTransformations() {
          throw new UnsupportedFunctionalityError({
            functionality: 'sandbox request transformations',
          });
        },
      } satisfies Sandbox,
    });
    const result = await agent.stream({
      session,
      prompt: 'In one sentence, what is the capital of France?',
    });

    await printFullStream({ result });

    console.log('finishReason:', await result.finishReason);
    console.log('usage:', await result.usage);
  } finally {
    await session?.destroy();
    await sandbox.delete();
  }
});
