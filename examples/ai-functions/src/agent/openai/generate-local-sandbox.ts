import { experimental_createSandbox } from 'ai';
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
    const result = await sandboxAgent.generate({
      prompt: 'List the files in the directory',
      experimental_sandbox: sandbox,
    });

    console.log(result.text);
  } finally {
    await sandbox.delete();
  }
});
