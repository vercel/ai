import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { tool, experimental_createSandbox } from 'ai';
import { z } from 'zod';
import { run } from '../../lib/run';
import { createGitHubCopilot } from './_create';

run(async () => {
  const events: string[] = [];
  const expectedEvents = [
    'onStart',
    'onStepStart',
    'onLanguageModelCallStart',
    'onLanguageModelCallEnd',
    'onToolExecutionStart',
    'onToolExecutionEnd',
    'onStepEnd',
    'onEnd',
  ];
  const weather = tool({
    description: 'Get the current temperature for a city.',
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }: { city: string }) => ({
      city,
      celsius: 12,
    }),
  });
  const agent = new HarnessAgent({
    harness: createGitHubCopilot(),
    tools: { weather },
    onStart: () => {
      events.push('onStart');
    },
    onStepStart: () => {
      events.push('onStepStart');
    },
    onLanguageModelCallStart: () => {
      events.push('onLanguageModelCallStart');
    },
    onLanguageModelCallEnd: () => {
      events.push('onLanguageModelCallEnd');
    },
    onToolExecutionStart: () => {
      events.push('onToolExecutionStart');
    },
    onToolExecutionEnd: () => {
      events.push('onToolExecutionEnd');
    },
    onStepEnd: () => {
      events.push('onStepEnd');
    },
    onEnd: () => {
      events.push('onEnd');
    },
  });

  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    ports: [4319],
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.generate({
      session,
      prompt:
        'Use the weather tool to get the weather in Paris, then answer in one sentence.',
    });
    const missingEvents = expectedEvents.filter(
      event => !events.includes(event),
    );
    if (missingEvents.length > 0) {
      throw new Error(
        `Lifecycle callbacks not called: ${missingEvents.join(', ')}`,
      );
    }
    console.log(result.text);
    console.log(events);
  } finally {
    if (session && 'destroy' in session) {
      await session.destroy();
    }
    await sandbox.delete();
  }
});
