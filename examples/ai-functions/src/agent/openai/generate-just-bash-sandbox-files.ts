import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { experimental_createSandbox } from 'ai';
import { run } from '../../lib/run';
import { sandboxAgent } from './sandbox-agent';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: justBashSandbox,
    providerOptions: {
      justBash: {
        overlayRoot: process.cwd(),
      },
    },
  });

  try {
    const result = await sandboxAgent.generate({
      prompt:
        'Write a haiku about TypeScript to a file named "haiku.txt", then read it back and summarize what it says.',
      experimental_sandbox: sandbox,
    });

    console.log(result.text);
  } finally {
    await sandbox.delete();
  }
});
