import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { run } from '../../lib/run';
import { sandboxAgent } from './sandbox-agent';
import { printFullStream } from '../../lib/print-full-stream';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 5 * 60 * 1000,
    providerOptions: {
      vercel: {
        runtime: 'node22',
      },
    },
  });

  try {
    const result = await sandboxAgent.stream({
      prompt: 'Run ls -la and tell me what you see.',
      experimental_sandbox: sandbox,
    });

    await printFullStream({ result });
  } finally {
    await sandbox.delete();
  }
});
