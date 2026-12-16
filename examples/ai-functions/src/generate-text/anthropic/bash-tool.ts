import { anthropic } from '@ai-sdk/anthropic';
import { experimental_createSandbox, generateText, isStepCount } from 'ai';
import { run } from '../../lib/run';
import { createLocalSandbox } from '../../sandbox/local-sandbox';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: createLocalSandbox({
      rootDirectory: `${process.env.HOME}/Downloads`,
    }),
  });

  try {
    const result = await generateText({
      model: anthropic('claude-opus-4-7'),
      tools: {
        bash: anthropic.tools.bash_20250124(),
      },
      experimental_sandbox: sandbox,
      stopWhen: isStepCount(2),
      prompt: 'List the files in my home directory.',
    });

    console.log(result.text);
  } finally {
    await sandbox.delete();
  }
});
