import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
import {
  createVercelNetworkSandboxSession,
  resumeVercelNetworkSandboxSession,
} from '@ai-sdk/sandbox-vercel';
import { stepCountIs, tool } from 'ai';
import { z } from 'zod/v4';
import { getHarnessAgentAuth } from '../_auth';
import { run } from '../../lib/run';

run(async () => {
  const agent = new HarnessAgent({
    harness: createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    }),
    auth: getHarnessAgentAuth(),
    getSandboxSession: ({ sandboxId }) =>
      resumeVercelNetworkSandboxSession({ sandboxId }),
    stopWhen: stepCountIs(1),
    tools: {
      getFirstCode: tool({
        description: 'Returns the first verification code.',
        inputSchema: z.object({}),
        execute: async () => ({ code: 'STEP_ONE_11' }),
      }),
      getSecondCode: tool({
        description: 'Returns the second verification code.',
        inputSchema: z.object({}),
        execute: async () => ({ code: 'STEP_TWO_22' }),
      }),
    },
  });

  const sandbox = await createVercelNetworkSandboxSession({
    template: await agent.getSandboxTemplate(),
  });
  try {
    const session = await agent.createSession({ sandboxSession: sandbox });

    let slice = 1;
    let result = await agent.generate({
      session,
      prompt:
        'First call getFirstCode (and wait for its result before calling anything else). Then call getSecondCode. Finally reply with both codes.',
    });

    console.log(
      `Slice ${slice}: steps=${result.steps.length}, finishReason=${result.finishReason}, stoppedBy=${result.stoppedBy}`,
    );

    if (result.stoppedBy !== 'stop-condition') {
      throw new Error(
        `Expected first slice to stop with stoppedBy='stop-condition', got ${result.stoppedBy}`,
      );
    }

    while (result.stoppedBy === 'stop-condition') {
      slice += 1;
      result = await agent.generate({
        session,
        messages: [],
      });
      console.log(
        `Slice ${slice}: steps=${result.steps.length}, finishReason=${result.finishReason}, stoppedBy=${result.stoppedBy}`,
      );
    }

    console.log('\nFinal text:', result.text);
    if (
      !result.text.includes('STEP_ONE_11') ||
      !result.text.includes('STEP_TWO_22')
    ) {
      throw new Error(
        `Final text did not include both verification codes: ${result.text}`,
      );
    }
  } finally {
    await sandbox.stop();
  }
});
