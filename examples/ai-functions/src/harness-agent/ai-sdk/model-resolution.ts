import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { registerTelemetry } from 'ai';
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
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
    telemetry: {
      functionId: 'harness-model-resolution-example',
    },
  });

  const sandboxSession = await createVercelNetworkSandboxSession({
    runtime: 'node24',
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
  });
  try {
    const session = await agent.createSession({ sandboxSession });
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
    await sandboxSession.destroy();
  }
});
