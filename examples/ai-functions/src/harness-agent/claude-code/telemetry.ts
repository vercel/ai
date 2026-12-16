import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  registerTelemetry,
  tool,
} from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const events: string[] = [];

  registerTelemetry({
    onStart: event => {
      events.push(`onStart:${event.functionId ?? 'none'}`);
    },
    onStepStart: event => {
      events.push(`onStepStart:${event.stepNumber}`);
    },
    onLanguageModelCallStart: () => {
      events.push('onLanguageModelCallStart');
    },
    onLanguageModelCallEnd: () => {
      events.push('onLanguageModelCallEnd');
    },
    onToolExecutionStart: event => {
      events.push(`onToolExecutionStart:${event.toolCall.toolName}`);
    },
    onToolExecutionEnd: event => {
      events.push(`onToolExecutionEnd:${event.toolCall.toolName}`);
    },
    onStepEnd: event => {
      events.push(`onStepEnd:${event.stepNumber}`);
    },
    onEnd: event => {
      const stepCount = 'steps' in event ? event.steps.length : 0;
      events.push(`onEnd:${stepCount}`);
    },
  });

  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
  });
  try {
    const agent = new HarnessAgent({
      harness: createClaudeCode(),
      auth: getHarnessAgentAuth(),
      getSandboxSession: async ({ sandboxId, abortSignal }) => {
        const sandbox = await experimental_getSandbox({
          provider: vercelSandbox,
          sandboxId,
          abortSignal,
        });
        await sandbox.resume({ abortSignal });
        return sandbox;
      },
      telemetry: {
        functionId: 'harness-telemetry-example',
      },
      tools: {
        getWeather: tool({
          description: 'Get the current weather for a city.',
          inputSchema: z.object({ city: z.string() }),
          execute: async ({ city }) => ({ city, temperatureC: 21 }),
        }),
      },
    });

    const session = await agent.createSession({ sandbox });
    const result = await agent.generate({
      session,
      prompt: 'Use getWeather for Paris and report the temperature.',
    });

    console.log('Text:', result.text);
    console.log('Telemetry events:', events);

    const required = [
      'onStart:harness-telemetry-example',
      'onStepStart:0',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onToolExecutionStart:getWeather',
      'onToolExecutionEnd:getWeather',
      'onStepEnd:0',
    ];
    for (const expected of required) {
      if (!events.includes(expected)) {
        throw new Error(
          `Missing expected telemetry event '${expected}'. Observed: ${events.join(', ')}`,
        );
      }
    }
    if (!events.some(event => event.startsWith('onEnd:'))) {
      throw new Error(
        `Missing expected onEnd telemetry event. Observed: ${events.join(', ')}`,
      );
    }
  } finally {
    await sandbox.delete();
  }
});
