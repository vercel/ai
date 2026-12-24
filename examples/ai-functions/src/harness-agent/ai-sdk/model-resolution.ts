import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import { registerTelemetry } from 'ai';
import { getHarnessAgentAuth } from '../_auth';
import { createExampleSandbox } from '../_sandbox';
import { run } from '../../lib/run';

run(async () => {
  const sandbox = createExampleSandbox();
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
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    getSandboxSession: sandbox.getSandboxSession,
    telemetry: {
      functionId: 'harness-model-resolution-example',
    },
  });

  try {
    const session = await agent.createSession({ sandboxId: sandbox.sandboxId });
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
    await sandbox.destroy();
  }
});
