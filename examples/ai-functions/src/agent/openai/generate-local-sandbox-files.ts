import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { experimental_createSandbox } from 'ai';
import { run } from '../../lib/run';
import { createLocalSandbox } from '../../sandbox/local-sandbox';
import { sandboxAgent } from './sandbox-agent';

run(async () => {
  const rootDirectory = await mkdtemp(join(tmpdir(), 'local-sandbox-files-'));
  const sandbox = await experimental_createSandbox({
    provider: createLocalSandbox({ rootDirectory }),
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
