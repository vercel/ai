import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  experimental_createSandbox,
  experimental_getSandbox,
  registerTelemetry,
} from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const observedModelIds: string[] = [];

  registerTelemetry({
    onLanguageModelCallStart: event => {
      if (event.modelId != null && event.modelId !== '') {
        observedModelIds.push(event.modelId);
      }
    },
    onStepEnd: event => {
      if (event.model.modelId !== '') {
        observedModelIds.push(event.model.modelId);
      }
    },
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
    telemetry: {
      functionId: 'harness-model-resolution-example',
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
  try {
    const session = await agent.createSession({ sandbox });
    const result = await agent.generate({
      session,
      prompt: 'Reply with exactly one word: OK.',
    });
    console.log('text:', result.text);

    const modelId = observedModelIds[0];
    if (modelId == null || modelId === '') {
      throw new Error('Telemetry did not report a resolved modelId.');
    }
    console.log('modelId:', modelId);
  } finally {
    await sandbox.delete();
  }
});
