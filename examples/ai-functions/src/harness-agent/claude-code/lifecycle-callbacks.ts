import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox, experimental_getSandbox, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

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
    auth: getHarnessAgentAuth(),
    harness: createClaudeCode(),
    getSandboxSession: async ({ sandboxId, abortSignal }) => {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId,
        abortSignal,
      });
      await sandbox.resume({ abortSignal });
      return sandbox;
    },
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
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: Awaited<ReturnType<typeof agent.createSession>> | undefined;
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
    if (
      session != null &&
      'destroy' in session &&
      typeof session.destroy === 'function'
    )
      await session.destroy();
    await sandbox.delete();
  }
});
