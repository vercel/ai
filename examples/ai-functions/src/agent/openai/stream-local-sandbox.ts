import { experimental_createSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';
import { createLocalSandbox } from '../../sandbox/local-sandbox';
import { sandboxAgent } from './sandbox-agent';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: createLocalSandbox({
      rootDirectory: `${process.env.HOME}/Downloads`,
    }),
  });

  try {
    const result = await sandboxAgent.stream({
      prompt: 'List the files in the directory',
      experimental_sandbox: sandbox,
    });

    await printFullStream({ result });
  } finally {
    await sandbox.delete();
  }
});
