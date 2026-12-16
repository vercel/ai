import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { createBashTool } from '@ai-sdk/tool-bash';
import { experimental_createSandbox, isStepCount, ToolLoopAgent } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const agent = new ToolLoopAgent({
    model: 'openai/gpt-6-astra',
    tools: { bash: createBashTool({ timeout: 10_000 }) },
    stopWhen: isStepCount(15),
  });
  const sandbox = await experimental_createSandbox({
    provider: justBashSandbox,
  });

  try {
    await sandbox.workspace.writeFiles({
      files: [
        {
          path: 'sales.json',
          content: JSON.stringify([
            { product: 'Apples', revenue: 120 },
            { product: 'Pears', revenue: 80 },
          ]),
        },
      ],
    });
    const result = await agent.generate({
      experimental_sandbox: sandbox,
      prompt:
        'What is our total sales revenue? Write a short summary to report.md.',
    });

    console.log(JSON.stringify(result.content, null, 2));
    console.log(await sandbox.workspace.readTextFile({ path: 'report.md' }));
  } finally {
    await sandbox.delete();
  }
});
