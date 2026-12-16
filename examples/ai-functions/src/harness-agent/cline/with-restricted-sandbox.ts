import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createCline } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  UnsupportedFunctionalityError,
  type Experimental_Sandbox as Sandbox,
} from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const cline = createCline();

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

  const agent = new HarnessAgent({
    harness: cline,
  });

  let exitCode = 0;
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
  } catch (err) {
    exitCode = 1;
    console.error('[example] failed:', err);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
    process.exit(exitCode);
  }
});
