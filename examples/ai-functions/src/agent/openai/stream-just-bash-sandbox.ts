import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { experimental_createSandbox } from 'ai';
import { run } from '../../lib/run';
import { sandboxAgent } from './sandbox-agent';
import { printFullStream } from '../../lib/print-full-stream';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: justBashSandbox,
    providerOptions: {
      justBash: {
        cwd: '/home/user',
      },
    },
  });

  try {
    const result = await sandboxAgent.stream({
      prompt:
        'Create a file named greeting.txt with a short greeting, then list the files and show the file contents.',
      experimental_sandbox: sandbox,
    });

    await printFullStream({ result });
  } finally {
    await sandbox.delete();
  }
});
